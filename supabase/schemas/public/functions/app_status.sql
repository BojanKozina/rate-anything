CREATE OR REPLACE FUNCTION public.app_status()
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select jsonb_build_object(
    'maintenance', s.maintenance,
    'message', s.maintenance_msg,
    'min_version', s.min_version,
    'banner', case when s.banner_on and btrim(s.banner_text) <> ''
                   then jsonb_build_object('tone', s.banner_tone, 'text', s.banner_text) end,
    'dev', public.is_dev(),
    'suspended', (select jsonb_build_object('at', su.at, 'reason', su.reason, 'note', su.note, 'username', p.username)
                  from public.suspensions su join public.profiles p on p.id = su.user_id
                  where su.user_id = (select auth.uid()))
  )
  from public.app_settings s
$function$;

REVOKE ALL ON FUNCTION "public"."app_status"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."app_status"() TO "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."app_status"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."app_status"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."app_status"() TO "service_role";
