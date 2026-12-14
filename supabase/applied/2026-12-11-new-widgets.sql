-- Four new home widgets: Hot takes, Because you liked..., Taste twin, Quick rate.
--
-- Run this whole file once in the Supabase SQL editor. It is idempotent: running it
-- twice changes nothing the second time.
--
-- WHY THESE ARE FUNCTIONS AND NOT QUERIES
-- user_media is read through `can_see_profile`, so a signed-in client only ever sees
-- its own rows plus public and followed profiles. Three of these widgets are about
-- everyone else: a community average, a friend's library, titles the user has not
-- met. They need to read past that policy, which means SECURITY DEFINER.
--
-- WHY NONE OF THEM TAKES A user_id
-- The handoff writes them as hot_takes(user_id, media). A SECURITY DEFINER function
-- runs as its owner and ignores RLS, so a user_id parameter would let any signed-in
-- caller pass somebody else's id and read that person's whole rating history straight
-- out of a private profile. Each one takes the caller from auth.uid() instead, which
-- cannot be spoofed. The media filter stays a parameter: it hides nothing.

begin;

-- ---------------------------------------------------------------- 1. quick rate
-- Skip means "stop offering me this", not "I have no opinion", so it is a property of
-- the row rather than of the session: a skip has to survive a reload. Undo clears it.
alter table public.user_media
  add column if not exists rating_skipped_at timestamptz;

-- The queue is: finished, never rated, never skipped, newest first.
create index if not exists user_media_unrated_idx
  on public.user_media (user_id, finished_at desc)
  where status = 'finished' and rating is null and rating_skipped_at is null;

-- -------------------------------------------------------------- 2. hot takes
-- Covers come back as a path, the same one api.ts resolves: asset_type 'cover',
-- lowest position wins. Returning an id instead would make every tile fetch again.
-- How far from the crowd a rating has to be before it is worth showing, and how many
-- other people have to have weighed in before "the crowd" means anything. Both are
-- here rather than in the client so the thresholds cannot drift between the two.
create or replace function public.hot_takes (
  media text default 'all',
  min_gap numeric default 1.0,
  min_raters integer default 20
)
  returns table (
    media_id bigint,
    title text,
    kind public.media_type,
    cover text,
    yours numeric,
    theirs numeric,
    raters integer,
    harsher boolean,
    -- the share of other raters the user is above or below, which is the "kinder than
    -- 91%" line. Counted in the direction of the gap, so it always reads as a majority.
    beat integer
  )
  language sql
  stable
  security definer
  set search_path to ''
  as $function$
    with mine as (
      select um.media_id, um.rating
      from public.user_media um
      where um.user_id = auth.uid() and um.rating is not null
    ),
    others as (
      select um.media_id,
             avg(um.rating)::numeric(4,2) as avg_rating,
             count(*)::integer            as raters
      from public.user_media um
      join mine on mine.media_id = um.media_id
      where um.user_id <> auth.uid() and um.rating is not null
      group by um.media_id
    )
    select m.id,
           m.name,
           m.media_type,
           (select a.path from public.media_assets a
             where a.media_id = m.id and a.asset_type = 'cover'
             order by a."position", a.id limit 1),
           mine.rating,
           others.avg_rating,
           others.raters,
           mine.rating < others.avg_rating,
           (select (100.0 * count(*) / nullif(others.raters, 0))::integer
              from public.user_media um2
             where um2.media_id = m.id
               and um2.user_id <> auth.uid()
               and um2.rating is not null
               -- counted the way the verdict reads: harsher means most of them scored
               -- it higher than you, kinder means most of them scored it lower
               and case when mine.rating < others.avg_rating
                        then um2.rating > mine.rating
                        else um2.rating < mine.rating end)
    from mine
    join others on others.media_id = mine.media_id
    join public.media m on m.id = mine.media_id
    where others.raters >= min_raters
      and abs(mine.rating - others.avg_rating) >= min_gap
      and (media = 'all' or m.media_type::text = media)
    order by abs(mine.rating - others.avg_rating) desc
    limit 10;
  $function$;

-- ---------------------------------------------------------- 3. because you liked
-- Theme overlap, weighted by how highly the user rates each theme. The contract is the
-- thing to keep stable here: item, kind, match, reason. A better recommender can
-- replace the body without the widget noticing.
create or replace function public.recommendations_for (
  seed_id bigint,
  media text default 'all',
  want integer default 3
)
  returns table (
    media_id bigint,
    title text,
    kind public.media_type,
    cover text,
    match integer,
    reason text
  )
  language sql
  stable
  security definer
  set search_path to ''
  as $function$
    with seed_themes as (
      select mt.theme_id, mt.accuracy
      from public.media_themes mt
      where mt.media_id = seed_id
    ),
    -- how much the user likes each theme, from what they have already rated
    taste as (
      select mt.theme_id, avg(um.rating) as liking
      from public.user_media um
      join public.media_themes mt on mt.media_id = um.media_id
      where um.user_id = auth.uid() and um.rating is not null
      group by mt.theme_id
    ),
    scored as (
      select mt.media_id,
             sum(st.accuracy * mt.accuracy * coalesce(taste.liking, 3.0) / 5.0) as score,
             -- the strongest shared theme becomes the one-line reason
             (array_agg(t.name order by st.accuracy * mt.accuracy desc))[1] as top_theme
      from seed_themes st
      join public.media_themes mt on mt.theme_id = st.theme_id
      join public.themes t on t.id = st.theme_id
      -- left, not inner: a theme the user has never rated anything in still counts
      -- towards the match, it just scores at the neutral 3.0 above
      left join taste on taste.theme_id = st.theme_id
      where mt.media_id <> seed_id
      group by mt.media_id
    )
    select m.id,
           m.name,
           m.media_type,
           (select a.path from public.media_assets a
             where a.media_id = m.id and a.asset_type = 'cover'
             order by a."position", a.id limit 1),
           -- scaled against the best match in this set, so the top card reads near 100
           least(100, greatest(1,
             (100.0 * scored.score / nullif(max(scored.score) over (), 0))::integer)),
           scored.top_theme
    from scored
    join public.media m on m.id = scored.media_id
    where scored.score > 0
      and (media = 'all' or m.media_type::text = media)
      -- anything already on a shelf is not a recommendation, whatever its status
      and not exists (select 1 from public.user_media um
                       where um.user_id = auth.uid() and um.media_id = m.id)
    order by scored.score desc
    limit want;
  $function$;

-- ---------------------------------------------------------------- 4. taste twin
create or replace function public.taste_twins (
  media text default 'all',
  min_shared integer default 5,
  agree_within numeric default 1.0
)
  returns table (
    friend_id uuid,
    username text,
    profile_image_url text,
    shared integer,
    agree integer,
    match integer,
    pick_media_id bigint,
    pick_title text,
    pick_kind public.media_type,
    pick_cover text,
    pick_rating numeric
  )
  language sql
  stable
  security definer
  set search_path to ''
  as $function$
    with mine as (
      select um.media_id, um.rating
      from public.user_media um
      join public.media m on m.id = um.media_id
      where um.user_id = auth.uid() and um.rating is not null
        and (media = 'all' or m.media_type::text = media)
    ),
    -- only people the user follows, and only once the follow was accepted
    mates as (
      select f.followee_id as id
      from public.follows f
      where f.follower_id = auth.uid() and f.accepted
    ),
    agreement as (
      select mates.id,
             count(*)::integer as shared,
             count(*) filter (
               where abs(um.rating - mine.rating) <= agree_within
             )::integer as agree
      from mates
      join public.user_media um on um.user_id = mates.id and um.rating is not null
      join mine on mine.media_id = um.media_id
      group by mates.id
      having count(*) >= min_shared
    )
    select a.id,
           p.username,
           p.profile_image_url,
           a.shared,
           a.agree,
           (100.0 * a.agree / a.shared)::integer,
           pick.media_id,
           pick.name,
           pick.media_type,
           pick.cover,
           pick.rating
    from agreement a
    join public.profiles p on p.id = a.id
    -- the thing they loved that the user has never shelved, newest first
    left join lateral (
      select um.media_id, m.name, m.media_type, um.rating,
             (select ma.path from public.media_assets ma
               where ma.media_id = m.id and ma.asset_type = 'cover'
               order by ma."position", ma.id limit 1) as cover
      from public.user_media um
      join public.media m on m.id = um.media_id
      where um.user_id = a.id
        and um.rating >= 4.5
        and (media = 'all' or m.media_type::text = media)
        and not exists (select 1 from public.user_media own
                         where own.user_id = auth.uid() and own.media_id = um.media_id)
      order by um.rated_at desc nulls last
      limit 1
    ) pick on true
    order by (100.0 * a.agree / a.shared) desc, a.shared desc;
  $function$;

-- Signed-in callers only. These read other people's rows by design, so `anon` must
-- not be able to reach them at all.
revoke all on function public.hot_takes(text, numeric, integer) from public, anon;
revoke all on function public.recommendations_for(bigint, text, integer) from public, anon;
revoke all on function public.taste_twins(text, integer, numeric) from public, anon;

grant execute on function public.hot_takes(text, numeric, integer) to authenticated;
grant execute on function public.recommendations_for(bigint, text, integer) to authenticated;
grant execute on function public.taste_twins(text, integer, numeric) to authenticated;

commit;
