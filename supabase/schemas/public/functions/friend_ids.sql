CREATE OR REPLACE FUNCTION public.friend_ids (
  target uuid
)
  RETURNS SETOF uuid
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select case when f.follower_id = target then f.followee_id else f.follower_id end
  from public.follows f
  where f.accepted and target in (f.follower_id, f.followee_id);
$function$;

REVOKE ALL ON FUNCTION "public"."friend_ids"(uuid) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."friend_ids"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."friend_ids"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."friend_ids"(uuid) TO "service_role";
