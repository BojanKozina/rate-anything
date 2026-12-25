CREATE OR REPLACE FUNCTION public.private_shelf_count (
  target uuid
)
  RETURNS integer
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select case when public.can_see_profile(target)
              then (select count(*)::int from public.shelves where user_id = target and private) else 0 end;
$function$;

REVOKE ALL ON FUNCTION "public"."private_shelf_count"(uuid) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."private_shelf_count"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."private_shelf_count"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."private_shelf_count"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."private_shelf_count"(uuid) TO "service_role";
