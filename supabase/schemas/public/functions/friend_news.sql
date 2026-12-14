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

revoke all on function public.friend_news() from public, anon;
grant execute on function public.friend_news() to authenticated;
