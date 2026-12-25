CREATE OR REPLACE FUNCTION public.notif_wants (
  p_user     uuid,
  p_pref_key text
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select coalesce((p.notification_prefs->>'paused')::boolean, false) = false
     and coalesce((p.notification_prefs->>p_pref_key)::boolean, true) = true
  from public.profiles p
  where p.id = p_user;
$function$;

REVOKE ALL ON FUNCTION "public"."notif_wants"(uuid, text) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."notif_wants"(uuid, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."notif_wants"(uuid, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."notif_wants"(uuid, text) TO "service_role";
