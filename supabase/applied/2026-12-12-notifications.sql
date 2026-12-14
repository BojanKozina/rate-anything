-- Notifications.
--
-- There is no notifications table and nothing writes rows into one. Every type the
-- app shows can be worked out from what is already here: a pending request is a
-- follows row, "they accepted" is that row turning accepted, a friend's rating is
-- their shelf, and the streak comes off your own. A log would be a second copy of
-- all of it, kept in step by triggers, and able to drift.
--
-- So the only thing stored is what the reader did: what has been read, and what has
-- been dismissed. Everything else is a question asked at the time.
begin;

-- --------------------------------------------------------------- what you've seen

create table if not exists public.notification_seen (
  user_id      uuid        not null references public.profiles (id) on delete cascade,
  -- A deterministic name for the event, built by the app: "acc:<uuid>",
  -- "rat:<uuid>:<media>", "streak:2026-12-12". The same event always names itself
  -- the same way, which is what lets a derived feed remember anything at all.
  key          text        not null check (length(key) between 1 and 120),
  read_at      timestamptz,
  dismissed_at timestamptz,
  primary key (user_id, key)
);

alter table public.notification_seen enable row level security;

-- Nobody has any business reading what another person has read.
drop policy if exists notification_seen_own on public.notification_seen;
create policy notification_seen_own on public.notification_seen
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update, delete on table public.notification_seen to authenticated;

-- ------------------------------------------------------------------ what you want

-- Three switches, not the handoff's four: there is no way to like a review in this
-- app yet, so a switch for it would govern nothing.
alter table public.profiles
  add column if not exists notification_prefs jsonb not null
    default '{"requests": true, "ratings": true, "streak": true}'::jsonb;

-- ------------------------------------------------------- when a request was agreed

-- created_at is when it was asked. "X accepted your request" needs when it was
-- answered, and the row is the only record of it.
alter table public.follows add column if not exists accepted_at timestamptz;

create or replace function public.follows_stamp_acceptance()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
  as $function$
  begin
    -- Set here rather than trusted from the client: follows_decide lets the followee
    -- write this row, and a date they chose could put the event anywhere in the feed.
    if new.accepted and not old.accepted then
      new.accepted_at := now();
    elsif not new.accepted then
      new.accepted_at := null;
    else
      new.accepted_at := old.accepted_at;
    end if;
    return new;
  end;
  $function$;

drop trigger if exists follows_stamp_acceptance on public.follows;
create trigger follows_stamp_acceptance
  before update on public.follows
  for each row execute function public.follows_stamp_acceptance();

-- ------------------------------------------------------------- requests and agrees

-- Pending requests and accepted-yours, in one read.
--
-- security definer because both halves need rows RLS hides: a stranger's profile is
-- not readable until you are friends, and follows only ever shows you your own rows,
-- so a mutual-friend count is impossible from the client. The guard is that every
-- figure is scoped to people who have already asked you — this cannot be pointed at
-- someone who has not.
create or replace function public.friend_news()
  returns table (
    kind              text,
    who               uuid,
    username          text,
    profile_image_url text,
    avatar_color      text,
    happened          timestamptz,
    mutual            integer,
    taste             integer
  )
  language sql
  stable
  security definer
  set search_path to ''
  as $function$
    with me as (select auth.uid() as id),
    pending as (
      select f.follower_id as who, f.created_at as happened
      from public.follows f
      where f.followee_id = (select id from me) and not f.accepted
    ),
    -- everyone you are already friends with, whichever side asked
    mine as (
      select case when f.follower_id = (select id from me) then f.followee_id
                  else f.follower_id end as id
      from public.follows f
      where f.accepted and (select id from me) in (f.follower_id, f.followee_id)
    ),
    mutuals as (
      select p.who, count(distinct mine.id)::integer as n
      from pending p
      join public.follows f
        on f.accepted and p.who in (f.follower_id, f.followee_id)
      join mine
        on mine.id = case when f.follower_id = p.who then f.followee_id
                          else f.follower_id end
      group by p.who
    ),
    ours as (
      select um.media_id, um.rating
      from public.user_media um
      where um.user_id = (select id from me) and um.rating is not null
    ),
    -- the same agreement figure Taste twins uses, so two screens cannot disagree
    agreement as (
      select p.who,
             (100.0 * count(*) filter (where abs(um.rating - ours.rating) <= 1.0)
                / count(*))::integer as pct
      from pending p
      join public.user_media um on um.user_id = p.who and um.rating is not null
      join ours on ours.media_id = um.media_id
      group by p.who
      -- below this it is noise, and the app shows nothing rather than a wrong number
      having count(*) >= 3
    )
    select 'request'::text, p.who, pr.username, pr.profile_image_url, pr.avatar_color,
           p.happened, coalesce(m.n, 0), a.pct
    from pending p
    join public.profiles pr on pr.id = p.who
    left join mutuals m on m.who = p.who
    left join agreement a on a.who = p.who
    union all
    select 'accepted'::text, f.followee_id, pr.username, pr.profile_image_url,
           pr.avatar_color, f.accepted_at, null::integer, null::integer
    from public.follows f
    join public.profiles pr on pr.id = f.followee_id
    where f.follower_id = (select id from me)
      and f.accepted
      and f.accepted_at is not null
    order by 6 desc;
  $function$;

-- ------------------------------------------------------------- friends on your own

-- A friend rating or picking out something that is on your shelf.
--
-- No security definer: a friend's shelf and profile are already readable through
-- can_see_profile, so row-level security is left to do the deciding. The function
-- is here for the join and the daily cap, not for extra rights.
-- Named window_days, not days: make_interval's own argument is called days, and
-- `days => days` is a coin toss over which one Postgres means.
create or replace function public.friend_highlights(
  window_days integer default 30,
  per_day     integer default 3
)
  returns table (
    who               uuid,
    username          text,
    profile_image_url text,
    avatar_color      text,
    media_id          bigint,
    title             text,
    kind              public.media_type,
    cover             text,
    theirs            numeric,
    yours             numeric,
    your_status       text,
    picked            boolean,
    happened          timestamptz
  )
  language sql
  stable
  as $function$
    with me as (select auth.uid() as id),
    mates as (
      select case when f.follower_id = (select id from me) then f.followee_id
                  else f.follower_id end as id
      from public.follows f
      where f.accepted and (select id from me) in (f.follower_id, f.followee_id)
    ),
    mine as (
      select um.media_id, um.rating, um.status
      from public.user_media um
      where um.user_id = (select id from me)
    ),
    -- Loved it, or put it in their Top 4. The heart is deliberately not here: it has
    -- no date on it, so it could never be placed in a feed.
    theirs as (
      select um.user_id as who, um.media_id, um.rating as theirs, false as picked,
             um.rated_at as happened
      from public.user_media um
      join mates on mates.id = um.user_id
      where um.rating >= 4.5
        and um.rated_at is not null
        and um.rated_at > now() - make_interval(days => window_days)
      union all
      select pf.user_id, pf.media_id, null::numeric, true, pf.created_at
      from public.profile_favourites pf
      join mates on mates.id = pf.user_id
      where pf.created_at > now() - make_interval(days => window_days)
    ),
    -- only things you have yourself: this is "someone liked a thing of yours", not a feed
    joined as (
      select t.*, mine.rating as yours, mine.status::text as your_status
      from theirs t
      join mine on mine.media_id = t.media_id
    ),
    -- at most `per_day` a day, newest first, so one busy friend cannot take over a day
    ranked as (
      select j.*, row_number() over (
        partition by (j.happened at time zone 'utc')::date order by j.happened desc
      ) as rn
      from joined j
    )
    select r.who, pr.username, pr.profile_image_url, pr.avatar_color,
           r.media_id, m.name, m.media_type,
           (select ma.path from public.media_assets ma
             where ma.media_id = m.id and ma.asset_type = 'cover'
             order by ma."position", ma.id limit 1),
           r.theirs, r.yours, r.your_status, r.picked, r.happened
    from ranked r
    join public.profiles pr on pr.id = r.who
    join public.media m on m.id = r.media_id
    where r.rn <= per_day
    order by r.happened desc;
  $function$;

-- ------------------------------------------------- the one left half-way symmetric

-- Taste twins still read friendship one way round: only people the caller had added
-- themselves. Since a single accepted row became a friendship read from either side,
-- that quietly dropped every friend who did the asking. Same function, symmetric
-- `mates`; everything else is as it was.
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
    -- a friendship is one accepted row, read from whichever side you are on
    mates as (
      select case when f.follower_id = auth.uid() then f.followee_id
                  else f.follower_id end as id
      from public.follows f
      where f.accepted and auth.uid() in (f.follower_id, f.followee_id)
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

-- Signed-in callers only: both read other people's rows by design.
revoke all on function public.friend_news() from public, anon;
revoke all on function public.friend_highlights(integer, integer) from public, anon;
grant execute on function public.friend_news() to authenticated;
grant execute on function public.friend_highlights(integer, integer) to authenticated;

commit;
