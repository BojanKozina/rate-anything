CREATE OR REPLACE FUNCTION public.cosine_svd (
  a real[],
  b real[]
)
  RETURNS real
  LANGUAGE sql
  IMMUTABLE
  PARALLEL SAFE
  STRICT
  SET search_path TO ''
  AS $function$
  select coalesce((
    select (sum(x * y) / nullif(sqrt(sum(x * x)) * sqrt(sum(y * y)), 0))::real
    from unnest(a, b) as t(x, y)
  ), 0::real);
$function$;

GRANT EXECUTE ON FUNCTION "public"."cosine_svd"(real[], real[]) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."cosine_svd"(real[], real[]) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."cosine_svd"(real[], real[]) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."cosine_svd"(real[], real[]) TO "service_role";
