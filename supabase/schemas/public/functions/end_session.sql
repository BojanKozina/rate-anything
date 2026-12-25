CREATE OR REPLACE FUNCTION public.end_session (
  sid uuid
)
  RETURNS void
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  delete from auth.sessions s
  where s.id = sid and s.user_id = auth.uid()
    and s.id is distinct from nullif(auth.jwt() ->> 'session_id', '')::uuid;
$function$;

REVOKE ALL ON FUNCTION "public"."end_session"(uuid) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."end_session"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."end_session"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."end_session"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."end_session"(uuid) TO "service_role";
