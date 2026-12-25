CREATE OR REPLACE FUNCTION public.search_catalog (
  p_query  text              DEFAULT ''::text,
  p_type   public.media_type DEFAULT NULL::public.media_type,
  p_status text              DEFAULT NULL::text,
  p_year   text              DEFAULT NULL::text,
  p_theme  text              DEFAULT NULL::text,
  p_sort   text              DEFAULT 'best'::text,
  p_limit  integer           DEFAULT 80,
  p_themes boolean           DEFAULT false
)
  RETURNS json
  LANGUAGE plpgsql
  STABLE
  SET search_path TO ''
  AS $function$
declare
  me uuid := auth.uid();
  q text := public.fold_title(left(coalesce(p_query, ''), 100));
  sq text := replace(q, ' ', '');
  one boolean := q ~ '^[a-z0-9]$';  -- a single letter is only looked for at the start
  out json;
begin
  if me is null then raise exception 'not signed in'; end if;
  -- typed something, but nothing in it can be searched
  if q = '' and btrim(coalesce(p_query, '')) <> '' then
    return json_build_object('items', '[]'::json, 'total', 0, 'types', '{}'::json,
      'statuses', '{}'::json, 'years', '{}'::json, 'themes', '{}'::json);
  end if;

  with named as materialized (
    select m.id, public.fold_title(m.name) f
    from public.media m
    where q <> '' and replace(public.fold_title(m.name), ' ', '') like '%' || sq || '%'
  ),
  hits as (
    select id, case
        when f = q or regexp_replace(f, '^(the|a|an) ', '') = q then 5
        when f like q || '%' or f like 'the ' || q || '%' then 4
        when ' ' || f like '% ' || q || '%' then 3
        when not one and f like '%' || q || '%' then 2
        when length(sq) > 4 then 2
      end tier
    from named
    union all
    -- whoever made it: studio, director or author, never the cast
    select c.media_id, 1
    from public.people p
    join public.media_credits c on c.person_id = p.id
    where length(q) > 2
      and public.fold_title(p.name) like '%' || q || '%'
      and ' ' || public.fold_title(p.name) like '% ' || q || '%'
      and c.role in ('developer', 'studio', 'director', 'author')
    union all
    select id, 0 from public.media where q = ''
  ),
  best as (select id, max(tier) tier from hits where tier is not null group by id),
  rows as materialized (
    select m.id, m.media_type, b.tier, um.status::text status, m.release_date,
      case
        when m.release_date is null then 'none'
        when m.release_date >= '2020-01-01' then '2020'
        when m.release_date >= '2010-01-01' then '2010'
        when m.release_date >= '2000-01-01' then '2000'
        when m.release_date >= '1900-01-01' then '1900'
        else 'old'
      end yr,
      -- the three sources count ratings on very different scales; this lines up a
      -- typical title of each
      ln(1 + coalesce(m.source_rating_count, m.external_rating_count, 0)
        / case m.media_type when 'game' then 1.0 when 'movie' then 50.0 else 5.0 end) pop,
      p_theme is null or exists (
        select 1 from public.media_themes mt join public.themes t on t.id = mt.theme_id
        where mt.media_id = m.id and t.canonical and t.name = p_theme and mt.accuracy >= 0.5
      ) kh
    from best b
    join public.media m on m.id = b.id
    left join public.user_media um on um.media_id = m.id and um.user_id = me
  ),
  -- each filter's own counts ignore that filter, so its other choices stay visible
  f as materialized (
    select r.*,
      p_type is null or media_type = p_type kt,
      case when p_status is null then true
           when p_status = 'none' then status is null
           when p_status = 'any' then status is not null
           else coalesce(status = p_status, false) end ks,
      p_year is null or yr = p_year ky
    from rows r
  ),
  page as (
    select f.*, m.name, m.external_id, row_number() over (order by
        case when p_sort = 'new' then f.release_date end desc nulls last,
        case when p_sort = 'old' then f.release_date end nulls last,
        case when p_sort = 'az' then public.fold_title(m.name) end,
        f.tier desc, f.pop desc, f.id) rn
    from f join public.media m on m.id = f.id
    where kt and ks and ky and kh
    order by rn
    limit least(greatest(p_limit, 1), 400)
  )
  select json_build_object(
    'items', coalesce((
      select json_agg(json_build_object(
        'id', page.id, 'type', page.media_type, 'title', page.name, 'externalId', page.external_id,
        'releaseDate', page.release_date, 'status', page.status,
        'cover', (
          select a.path from public.media_assets a
          left join public.user_media u on u.media_id = page.id and u.user_id = me
          where a.media_id = page.id and a.asset_type = 'cover'
          order by (a.id = u.cover_asset_id) desc nulls last, a.position limit 1),
        'by', (
          select p.name from public.media_credits c join public.people p on p.id = c.person_id
          where c.media_id = page.id and c.role in ('developer', 'director', 'author')
          order by p.id limit 1)
      ) order by rn) from page), '[]'::json),
    'total', (select count(*) from f where kt and ks and ky and kh),
    'types', (select coalesce(json_object_agg(media_type, n), '{}') from
      (select media_type, count(*) n from f where ks and ky and kh group by 1) x),
    'statuses', (select coalesce(json_object_agg(s, n), '{}') from
      (select coalesce(status, 'none') s, count(*) n from f where kt and ky and kh group by 1) x),
    'years', (select coalesce(json_object_agg(yr, n), '{}') from
      (select yr, count(*) n from f where kt and ks and kh group by 1) x),
    'themes', case when p_themes then (
      select json_object_agg(t.name, coalesce(x.n, 0)) from public.themes t
      left join (
        select mt.theme_id, count(*) n from f join public.media_themes mt on mt.media_id = f.id
        where kt and ks and ky and mt.accuracy >= 0.5 group by 1
      ) x on x.theme_id = t.id
      where t.canonical) end
  ) into out;
  return out;
end
$function$;

REVOKE ALL ON FUNCTION "public"."search_catalog"(text, public.media_type, text, text, text, text, integer, boolean) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."search_catalog"(text, public.media_type, text, text, text, text, integer, boolean) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."search_catalog"(text, public.media_type, text, text, text, text, integer, boolean) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."search_catalog"(text, public.media_type, text, text, text, text, integer, boolean) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."search_catalog"(text, public.media_type, text, text, text, text, integer, boolean) TO "service_role";
