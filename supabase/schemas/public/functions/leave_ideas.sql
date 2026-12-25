CREATE OR REPLACE FUNCTION public.leave_ideas (
  p_friend uuid
)
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  with me as (
    select auth.uid() as id, public.can_see_profile(p_friend) as seen
    where p_friend in (select public.friend_ids(auth.uid()))
  ),
  skip as (
    select um.media_id from public.user_media um, me where me.seen and um.user_id = p_friend and um.status = 'finished'
    union
    select l.media_id from public.left_titles l, me where l.from_id = me.id and l.to_id = p_friend
  ),
  taste as (
    select mt.theme_id, sum(mt.accuracy * (um.rating - 3))::real as w
    from me
    join public.user_media um on um.user_id = p_friend and um.rating >= 3.5
    join public.media_themes mt on mt.media_id = um.media_id
    where me.seen
    group by mt.theme_id
  ),
  ideas as (
    select um.media_id, um.rating,
           coalesce(sum(mt.accuracy * t.w) / nullif(sqrt(sum(mt.accuracy * mt.accuracy)), 0), 0) as fit
    from me
    join public.user_media um on um.user_id = me.id and um.status = 'finished' and um.rating >= 4
    left join public.media_themes mt on mt.media_id = um.media_id
    left join taste t on t.theme_id = mt.theme_id
    where um.media_id not in (select media_id from skip)
    group by um.media_id, um.rating
    order by fit desc, um.rating desc, um.media_id
    limit 6
  )
  select jsonb_build_object(
    'seen', me.seen,
    'skip', coalesce((select jsonb_agg(media_id) from skip), '[]'),
    'likes', coalesce((select jsonb_agg(name) from (
      select th.name from taste join public.themes th on th.id = taste.theme_id order by taste.w desc, th.name limit 2) x), '[]'),
    'ideas', coalesce((select jsonb_agg(media_id order by fit desc, rating desc, media_id) from ideas), '[]')
  )
  from me;
$function$;

REVOKE ALL ON FUNCTION "public"."leave_ideas"(uuid) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."leave_ideas"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."leave_ideas"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."leave_ideas"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."leave_ideas"(uuid) TO "service_role";
