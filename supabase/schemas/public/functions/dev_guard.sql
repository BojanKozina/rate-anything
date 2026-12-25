CREATE OR REPLACE FUNCTION public.dev_guard()
  RETURNS void
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if not public.is_dev() then
    raise exception 'not found' using errcode = '42501';
  end if;
end $function$;

REVOKE ALL ON FUNCTION "public"."dev_guard"() FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_guard"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_guard"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_guard"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_guard"() TO "service_role";
