CREATE OR REPLACE FUNCTION public.dev_settings()
  RETURNS public.app_settings
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare r public.app_settings;
begin
  perform public.dev_guard();
  select * into r from public.app_settings;
  return r;
end $function$;

REVOKE ALL ON FUNCTION "public"."dev_settings"() FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_settings"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_settings"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_settings"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_settings"() TO "service_role";
