CREATE OR REPLACE FUNCTION public.my_sessions()
  RETURNS TABLE (
    id         uuid,
    user_agent text,
    last_used  timestamp with time zone,
    current    boolean
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select s.id, s.user_agent, coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at),
         s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid
  from auth.sessions s where s.user_id = auth.uid()
  order by 4 desc, 3 desc;
$function$;

REVOKE ALL ON FUNCTION "public"."my_sessions"() FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."my_sessions"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."my_sessions"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."my_sessions"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."my_sessions"() TO "service_role";
