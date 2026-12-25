CREATE OR REPLACE FUNCTION public.blocked_with (
  other uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select exists (select 1 from public.blocks b
                  where (b.user_id = auth.uid() and b.target_id = other)
                     or (b.user_id = other and b.target_id = auth.uid()));
$function$;

REVOKE ALL ON FUNCTION "public"."blocked_with"(uuid) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."blocked_with"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."blocked_with"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."blocked_with"(uuid) TO "service_role";
