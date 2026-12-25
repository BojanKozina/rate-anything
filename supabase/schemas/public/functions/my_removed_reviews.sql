CREATE OR REPLACE FUNCTION public.my_removed_reviews()
  RETURNS TABLE (
    review_id  bigint,
    at         timestamp with time zone,
    reason     text,
    note       text,
    media_id   bigint,
    title      text,
    kind       public.media_type,
    can_repost boolean
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select x.review_id, x.at, x.reason, x.note, m.id, m.name, m.media_type, x.times < 2
  from public.review_removals x
  join public.reviews r on r.id = x.review_id
  join public.media m on m.id = r.media_id
  where r.user_id = (select auth.uid()) and x.lifted_at is null
$function$;

REVOKE ALL ON FUNCTION "public"."my_removed_reviews"() FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."my_removed_reviews"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."my_removed_reviews"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."my_removed_reviews"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."my_removed_reviews"() TO "service_role";
