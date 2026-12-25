CREATE OR REPLACE FUNCTION public.delete_shelf (
  shelf bigint
)
  RETURNS void
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  delete from public.shelves where id = shelf and user_id = auth.uid();
$function$;

REVOKE ALL ON FUNCTION "public"."delete_shelf"(bigint) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."delete_shelf"(bigint) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."delete_shelf"(bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."delete_shelf"(bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."delete_shelf"(bigint) TO "service_role";
