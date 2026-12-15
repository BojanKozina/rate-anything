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
        -- a muted friend is still a friend, but never your taste twin
        and not exists (select 1 from public.mutes mu
                         where mu.user_id = auth.uid()
                           and mu.target_id = case when f.follower_id = auth.uid() then f.followee_id else f.follower_id end)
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

revoke all on function public.taste_twins(text, integer, numeric) from public, anon;
grant execute on function public.taste_twins(text, integer, numeric) to authenticated;
