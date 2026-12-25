CREATE OR REPLACE FUNCTION public.my_series()
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  SET search_path TO ''
  AS $function$
  with done as (
    select m.id, m.media_type, m.series_id, m.series_name, m.series_checked_at
    from public.user_media um join public.media m on m.id = um.media_id
    where um.user_id = (select auth.uid()) and um.status = 'finished'
  ),
  mine as (
    select series_id, media_type, max(series_name) as name from done where series_id is not null group by 1, 2
  ),
  parts as (
    select s.series_id, s.media_type, s.name, b.external_id, b.title, b.position, x.id as media_id,
           coalesce(x.cover, b.cover) as cover, x.status, x.rating, coalesce(x.release_date, b.release_date) as release_date,
           -- a saved book without a date is not out yet; an unsaved one was simply never dated
           case when coalesce(x.release_date, b.release_date) is not null
                then coalesce(x.release_date, b.release_date) <= current_date
                else s.media_type = 'book' and x.id is null end as is_out
    from mine s
    join public.series_books b on b.series_id = s.series_id and b.position = trunc(b.position)
    left join lateral (
      select m.id, m.release_date, um.status, um.rating,
             coalesce((select a.path from public.media_assets a where a.id = um.cover_asset_id),
                      (select a.path from public.media_assets a where a.media_id = m.id and a.asset_type = 'cover'
                       order by a.position, a.id limit 1)) as cover
      from public.media m
      left join public.user_media um on um.media_id = m.id and um.user_id = (select auth.uid())
      where m.media_type = s.media_type
        -- by number as well as id: a remake, or an imported book, is another row for the same part
        and ((m.series_id = s.series_id and m.series_position = b.position)
             or (m.external_source = case s.media_type when 'game' then 'igdb' when 'movie' then 'tmdb' else 'hardcover' end
                 and m.external_id = b.external_id))
      order by (um.status is not distinct from 'finished') desc, (um.status is not null) desc,
               (m.external_id = b.external_id) desc, m.id
      limit 1
    ) x on true
  )
  select jsonb_build_object(
    'parts', coalesce((select jsonb_agg(to_jsonb(p) order by p.series_id, p.position, p.external_id) from parts p), '[]'),
    'away', coalesce((select jsonb_agg(a.series_id) from public.series_put_away a where a.user_id = (select auth.uid())), '[]'),
    -- finished titles nobody has looked up a series for, or not for a month
    'due', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'type', d.media_type)) from done d
                     where d.media_type in ('game', 'movie')
                       and (d.series_checked_at is null or d.series_checked_at < now() - interval '30 days')), '[]')
  );
$function$;

REVOKE ALL ON FUNCTION "public"."my_series"() FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."my_series"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."my_series"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."my_series"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."my_series"() TO "service_role";
