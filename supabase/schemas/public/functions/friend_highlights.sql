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
        -- friends who turned off "Show my activity to friends" stay out of the feed
        and coalesce((select p.share_activity from public.profiles p
                      where p.id = case when f.follower_id = (select id from me) then f.followee_id else f.follower_id end), true)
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

revoke all on function public.friend_highlights(integer, integer) from public, anon;
grant execute on function public.friend_highlights(integer, integer) to authenticated;
