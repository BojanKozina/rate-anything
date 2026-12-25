CREATE OR REPLACE FUNCTION public.friends_of (
  target uuid,
  after  text    DEFAULT NULL::text,
  lim    integer DEFAULT 50
)
  RETURNS TABLE (
    id                uuid,
    username          text,
    avatar_color      text,
    profile_image_url text,
    mutual            integer,
    tie               text,
    total             integer
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  with list as (
    select p.id, p.username from public.profiles p
    where p.id in (select public.friend_ids(target))
      and public.can_see_profile(target)
      and not public.blocked_with(p.id)
  )
  select r.*, (select count(*)::int from list)
  from list p, lateral public.person_row(p.id, auth.uid()) r
  where after is null or p.username > after
  order by p.username
  limit least(greatest(coalesce(lim, 50), 1), 200);
$function$;

REVOKE ALL ON FUNCTION "public"."friends_of"(uuid, text, integer) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."friends_of"(uuid, text, integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."friends_of"(uuid, text, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."friends_of"(uuid, text, integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."friends_of"(uuid, text, integer) TO "service_role";
