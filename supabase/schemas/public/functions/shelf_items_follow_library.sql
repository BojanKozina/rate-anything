CREATE OR REPLACE FUNCTION public.shelf_items_follow_library()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  delete from public.shelf_items si using public.shelves s
   where si.shelf_id = s.id and s.user_id = old.user_id and si.media_id = old.media_id;
  return old;
end $function$;

REVOKE ALL ON FUNCTION "public"."shelf_items_follow_library"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."shelf_items_follow_library"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."shelf_items_follow_library"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."shelf_items_follow_library"() TO "service_role";
