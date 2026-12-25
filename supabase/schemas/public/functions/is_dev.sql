CREATE OR REPLACE FUNCTION public.is_dev()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select exists (select 1 from public.devs where user_id = (select auth.uid()))
$function$;

REVOKE ALL ON FUNCTION "public"."is_dev"() FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."is_dev"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."is_dev"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_dev"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_dev"() TO "service_role";
