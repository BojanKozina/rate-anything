CREATE OR REPLACE FUNCTION public.unblock_user (
  target uuid
)
  RETURNS void
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  delete from public.blocks where user_id = auth.uid() and target_id = target;
$function$;

REVOKE ALL ON FUNCTION "public"."unblock_user"(uuid) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."unblock_user"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."unblock_user"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."unblock_user"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."unblock_user"(uuid) TO "service_role";
