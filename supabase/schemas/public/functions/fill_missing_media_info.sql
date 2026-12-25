CREATE OR REPLACE FUNCTION public.fill_missing_media_info (
  p_media_id              bigint,
  p_summary               text    DEFAULT NULL::text,
  p_release_date          date    DEFAULT NULL::date,
  p_external_rating       real    DEFAULT NULL::real,
  p_external_rating_count integer DEFAULT NULL::integer,
  p_series_id             integer DEFAULT NULL::integer,
  p_series_name           text    DEFAULT NULL::text,
  p_series_position       numeric DEFAULT NULL::numeric,
  p_series_count          integer DEFAULT NULL::integer
)
  RETURNS void
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  update public.media
  set summary = coalesce(nullif(summary, ''), nullif(trim(p_summary), '')),
      release_date = coalesce(release_date, p_release_date),
      external_rating = coalesce(external_rating, p_external_rating),
      external_rating_count = coalesce(external_rating_count, p_external_rating_count),
      series_id = coalesce(series_id, p_series_id),
      series_name = coalesce(nullif(series_name, ''), nullif(trim(p_series_name), '')),
      series_position = coalesce(series_position, p_series_position),
      series_count = coalesce(series_count, p_series_count)
  where id = p_media_id
    and (
      nullif(summary, '') is null
      or release_date is null
      or external_rating is null
      or external_rating_count is null
      or series_id is null
      or nullif(series_name, '') is null
      or series_position is null
      or series_count is null
    );
$function$;

REVOKE ALL ON FUNCTION "public"."fill_missing_media_info"(bigint, text, date, real, integer, integer, text, numeric, integer) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."fill_missing_media_info"(bigint, text, date, real, integer, integer, text, numeric, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."fill_missing_media_info"(bigint, text, date, real, integer, integer, text, numeric, integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fill_missing_media_info"(bigint, text, date, real, integer, integer, text, numeric, integer) TO "service_role";
