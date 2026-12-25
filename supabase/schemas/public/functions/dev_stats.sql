CREATE OR REPLACE FUNCTION public.dev_stats()
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare week timestamptz := now() - interval '7 days';
begin
  perform public.dev_guard();
  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'users_week', (select count(*) from public.profiles where created_at > week),
    'shelf_items', (select count(*) from public.shelf_items),
    'shelves', (select count(*) from public.shelves),
    'reviews', (select count(*) from public.reviews r
                where btrim(coalesce(r.title, '') || coalesce(r.body, '')) <> '' and not public.review_removed(r.id)),
    'reviews_week', (select count(*) from public.reviews r
                     where btrim(coalesce(r.title, '') || coalesce(r.body, '')) <> '' and not public.review_removed(r.id) and r.created_at > week)
  );
end $function$;

REVOKE ALL ON FUNCTION "public"."dev_stats"() FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_stats"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_stats"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_stats"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_stats"() TO "service_role";
