CREATE OR REPLACE FUNCTION public.taste_twins (
  media        text    DEFAULT 'all'::text,
  min_shared   integer DEFAULT 5,
  agree_within numeric DEFAULT 1.0
)
  RETURNS TABLE (
    friend_id         uuid,
    username          text,
    profile_image_url text,
    shared            integer,
    agree             integer,
    match             integer,
    pick_media_id     bigint,
    pick_title        text,
    pick_kind         public.media_type,
    pick_cover        text,
    pick_rating       numeric,
    both_loved        bigint[]
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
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
           pick.rating,
           -- the best of what you agree on; the app has these titles on your own shelf
           array(select um.media_id
                 from public.user_media um
                 join mine on mine.media_id = um.media_id
                 where um.user_id = a.id and um.rating >= 4 and mine.rating >= 4
                 order by um.rating + mine.rating desc, um.rated_at desc nulls last, um.media_id
                 limit 4)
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

REVOKE ALL ON FUNCTION "public"."taste_twins"(text, integer, numeric) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."taste_twins"(text, integer, numeric) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."taste_twins"(text, integer, numeric) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."taste_twins"(text, integer, numeric) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."taste_twins"(text, integer, numeric) TO "service_role";
