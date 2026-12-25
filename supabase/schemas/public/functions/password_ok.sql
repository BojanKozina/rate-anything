CREATE OR REPLACE FUNCTION public.password_ok (
  pw text
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select coalesce((select u.encrypted_password = extensions.crypt(pw, u.encrypted_password)
                   from auth.users u where u.id = auth.uid()), false);
$function$;

REVOKE ALL ON FUNCTION "public"."password_ok"(text) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."password_ok"(text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."password_ok"(text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."password_ok"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."password_ok"(text) TO "service_role";
