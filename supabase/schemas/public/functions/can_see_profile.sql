CREATE OR REPLACE FUNCTION public.can_see_profile (
  target uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$select
    target = auth.uid()
    or exists (select 1 from public."profiles" p
                where p.id = target and p."public")
    or exists (select 1 from public."follows" f
                where f.follower_id = auth.uid() and f.followee_id = target and f.accepted);$function$;

GRANT EXECUTE ON FUNCTION "public"."can_see_profile"(uuid) TO PUBLIC, "anon", "authenticated";

GRANT EXECUTE ON FUNCTION "public"."can_see_profile"(uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."can_see_profile"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."can_see_profile"(uuid) TO "postgres";
