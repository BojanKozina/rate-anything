CREATE OR REPLACE FUNCTION public.leave_friends (
  p_media bigint DEFAULT NULL::bigint
)
  RETURNS TABLE (
    id       uuid,
    username text,
    photo    text,
    colour   text,
    logged   boolean,
    why      text
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select p.id, p.username, p.profile_image_url, p.avatar_color,
         case when seen.ok then exists (select 1 from public.user_media um where um.user_id = p.id) end,
         case when seen.ok and exists (select 1 from public.user_media um
                                       where um.user_id = p.id and um.media_id = p_media and um.status = 'finished') then 'finished'
              when exists (select 1 from public.left_titles l
                           where l.from_id = auth.uid() and l.to_id = p.id and l.media_id = p_media) then 'left' end
  from public.profiles p
  cross join lateral (select public.can_see_profile(p.id) as ok) seen
  where p.id in (select public.friend_ids(auth.uid()))
  order by p.username
  limit 500;
$function$;

REVOKE ALL ON FUNCTION "public"."leave_friends"(bigint) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."leave_friends"(bigint) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."leave_friends"(bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."leave_friends"(bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."leave_friends"(bigint) TO "service_role";
