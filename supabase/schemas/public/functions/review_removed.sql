CREATE OR REPLACE FUNCTION public.review_removed (
  rid bigint
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select exists (select 1 from public.review_removals where review_id = rid and lifted_at is null)
$function$;

REVOKE ALL ON FUNCTION "public"."review_removed"(bigint) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."review_removed"(bigint) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."review_removed"(bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."review_removed"(bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."review_removed"(bigint) TO "service_role";
