CREATE OR REPLACE FUNCTION public.theme_svd (
  p_media_id bigint
)
  RETURNS real[]
  LANGUAGE sql
  STABLE
  SET search_path TO ''
  AS $function$
  with top as (
    select mt.accuracy * coalesce(t.idf, 1.0) as w, t.svd_row
    from public.media_themes mt
    join public.themes t on t.id = mt.theme_id
    where mt.media_id = p_media_id and t.svd_row is not null and mt.accuracy > 0
    order by mt.accuracy desc
    limit 14
  ),
  raw as (
    select d, sum(top.w * top.svd_row[d]) as v
    from top, generate_series(1, 64) d
    group by d
  ),
  n as (select sqrt(sum(v * v)) as norm from raw)
  select case when (select norm from n) > 0
              then array_agg(round((raw.v / (select norm from n))::numeric, 4)::real order by raw.d)
         end
  from raw;
$function$;

REVOKE ALL ON FUNCTION "public"."theme_svd"(bigint) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."theme_svd"(bigint) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."theme_svd"(bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."theme_svd"(bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."theme_svd"(bigint) TO "service_role";
