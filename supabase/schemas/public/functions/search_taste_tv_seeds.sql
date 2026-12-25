CREATE OR REPLACE FUNCTION public.search_taste_tv_seeds (
  p_query text,
  p_limit integer DEFAULT 8
)
  RETURNS TABLE (
    id    bigint,
    title text,
    kind  public.media_type,
    year  text,
    cover text
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  with q as (
    select r.raw_txt,
           replace(replace(replace(r.raw_txt, '\', '\\'), '%', '\%'), '_', '\_') as esc_txt
    from (select nullif(trim(p_query), '') as raw_txt) r
  )
  select m.id,
         m.name as title,
         m.media_type as kind,
         coalesce(to_char(m.release_date, 'YYYY'), '') as year,
         (select a.path from public.media_assets a
           where a.media_id = m.id and a.asset_type = 'cover' and a.path not ilike '%nophoto%'
           order by a."position", a.id limit 1) as cover
  from public.media m
  cross join q
  where q.raw_txt is not null
    and m.name ilike ('%' || q.esc_txt || '%') escape '\'
    and exists (
      select 1 from public.media_themes mt
      where mt.media_id = m.id and mt.accuracy >= 0.25
    )
  order by (case when lower(m.name) = lower(q.raw_txt) then 0
                 when lower(m.name) like (lower(q.esc_txt) || '%') escape '\' then 1 else 2 end),
           coalesce(m.external_rating_count, 0) desc,
           m.id
  limit greatest(1, least(16, coalesce(p_limit, 8)));
$function$;

REVOKE ALL ON FUNCTION "public"."search_taste_tv_seeds"(text, integer) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."search_taste_tv_seeds"(text, integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."search_taste_tv_seeds"(text, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."search_taste_tv_seeds"(text, integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."search_taste_tv_seeds"(text, integer) TO "service_role";
