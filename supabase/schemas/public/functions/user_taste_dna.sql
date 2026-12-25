CREATE OR REPLACE FUNCTION public.user_taste_dna (
  limit_n integer DEFAULT 8
)
  RETURNS TABLE (
    theme  text,
    liking numeric,
    items  integer,
    kinds  text[]
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select t.name as theme,
         round(avg(um.rating)::numeric, 2) as liking,
         count(distinct um.media_id)::integer as items,
         array_agg(distinct m.media_type::text order by m.media_type::text) as kinds
  from public.user_media um
  join public.media m on m.id = um.media_id
  join public.media_themes mt on mt.media_id = um.media_id
  join public.themes t on t.id = mt.theme_id
  where um.user_id = (select auth.uid())
    and (um.rating >= 3.5 or um.favourited)
    and mt.accuracy >= 0.35
  group by t.name, t.idf
  order by sum(mt.accuracy * coalesce(t.idf, 1.0) * (coalesce(um.rating, 4.5) - 2.5)) desc
  limit limit_n;
$function$;

REVOKE ALL ON FUNCTION "public"."user_taste_dna"(integer) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."user_taste_dna"(integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."user_taste_dna"(integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."user_taste_dna"(integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."user_taste_dna"(integer) TO "service_role";
