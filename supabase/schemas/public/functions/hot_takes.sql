CREATE OR REPLACE FUNCTION public.hot_takes (
  media      text    DEFAULT 'all'::text,
  min_gap    numeric DEFAULT 1.0,
  min_raters integer DEFAULT 20
)
  RETURNS TABLE (
    media_id bigint,
    title    text,
    kind     public.media_type,
    cover    text,
    yours    numeric,
    theirs   numeric,
    raters   integer,
    harsher  boolean,
    beat     integer
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
    with mine as (
      select um.media_id, um.rating
      from public.user_media um
      where um.user_id = auth.uid() and um.rating is not null
    ),
    seen as (
      select um.media_id, um.rating
      from public.user_media um
      join mine on mine.media_id = um.media_id
      where um.user_id <> auth.uid() and um.rating is not null
        and public.can_see_profile(um.user_id)
    ),
    others as (
      select s.media_id, avg(s.rating)::numeric(4,2) as avg_rating, count(*)::integer as raters
      from seen s group by s.media_id
    )
    select m.id, m.name, m.media_type,
           (select a.path from public.media_assets a
             where a.media_id = m.id and a.asset_type = 'cover'
             order by a."position", a.id limit 1),
           mine.rating, others.avg_rating, others.raters,
           mine.rating < others.avg_rating,
           (select (100.0 * count(*) / nullif(others.raters, 0))::integer
              from seen s2
             where s2.media_id = m.id
               -- harsher: most scored it higher than you; kinder: most scored it lower
               and case when mine.rating < others.avg_rating
                        then s2.rating > mine.rating
                        else s2.rating < mine.rating end)
    from mine
    join others on others.media_id = mine.media_id
    join public.media m on m.id = mine.media_id
    where others.raters >= greatest(min_raters, 5)
      and abs(mine.rating - others.avg_rating) >= min_gap
      and (media = 'all' or m.media_type::text = media)
    order by abs(mine.rating - others.avg_rating) desc
    limit 10;
  $function$;

REVOKE ALL ON FUNCTION "public"."hot_takes"(text, numeric, integer) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."hot_takes"(text, numeric, integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."hot_takes"(text, numeric, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."hot_takes"(text, numeric, integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."hot_takes"(text, numeric, integer) TO "service_role";
