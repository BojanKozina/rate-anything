CREATE OR REPLACE FUNCTION public.my_settings()
  RETURNS TABLE (
    home_layout        jsonb,
    notification_prefs jsonb,
    friend_requests    text,
    share_activity     boolean,
    email              text
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
    select p.home_layout, p.notification_prefs, p.friend_requests, p.share_activity, u.email::text
    from public.profiles p join auth.users u on u.id = p.id where p.id = auth.uid();
  $function$;

REVOKE ALL ON FUNCTION "public"."my_settings"() FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."my_settings"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."my_settings"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."my_settings"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."my_settings"() TO "service_role";
