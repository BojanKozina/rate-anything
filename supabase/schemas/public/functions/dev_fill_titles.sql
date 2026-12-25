CREATE OR REPLACE FUNCTION public.dev_fill_titles (
  p_items jsonb
)
  RETURNS bigint[]
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  v_ids bigint[];
begin
  perform public.dev_guard();

  select array_agg(s.id) into v_ids
  from (
    select m.id
    from public.media m
    where m.id in (select (i->>'id')::bigint from jsonb_array_elements(p_items) i)
    order by m.id
    for no key update skip locked
  ) s;
  if v_ids is null then
    return '{}';
  end if;

  update public.media m
  set summary = coalesce(nullif(m.summary, ''), nullif(r.summary, '')),
      -- the import only knew the year and stored 1 January
      release_date = case
        when m.release_date is null then r.release_date
        when to_char(m.release_date, 'MM-DD') = '01-01'
         and (extract(year from m.release_date) = extract(year from r.release_date)
              -- the imported books carry a reprint's year (Giovanni's Room: 2000)
              or (m.external_source = 'bookgenome' and r.release_date < m.release_date)) then r.release_date
        else m.release_date
      end,
      source_rating = coalesce(r.rating, m.source_rating),
      source_rating_count = coalesce(r.rating_count, m.source_rating_count),
      series_id = coalesce(m.series_id, r.series_id),
      series_name = coalesce(nullif(m.series_name, ''), r.series_name),
      series_position = coalesce(m.series_position, r.series_position),
      series_count = coalesce(m.series_count, r.series_count),
      source_checked_at = now()
  from jsonb_to_recordset(p_items)
    as r(id bigint, summary text, release_date date, rating real, rating_count integer, checked boolean,
         series_id integer, series_name text, series_position numeric, series_count integer)
  where m.id = r.id and m.id = any(v_ids) and r.checked;

  -- a first cover, only where there is none
  insert into public.media_assets (media_id, asset_type, path, position)
  select r.id, 'cover', r.cover, 0
  from jsonb_to_recordset(p_items) as r(id bigint, cover text)
  where r.id = any(v_ids) and r.cover <> ''
    and not exists (
      select 1 from public.media_assets a where a.media_id = r.id and a.asset_type = 'cover'
    )
  on conflict do nothing;

  -- a bigger copy of the same picture; the row keeps its id, so a chosen cover stays chosen
  update public.media_assets a
  set path = r.big_cover
  from jsonb_to_recordset(p_items) as r(id bigint, asset_id bigint, small_cover text, big_cover text)
  where a.id = r.asset_id and a.media_id = r.id and a.path = r.small_cover and r.id = any(v_ids)
    and not exists (
      select 1 from public.media_assets b
      where b.media_id = r.id and b.asset_type = 'cover' and b.path = r.big_cover
    );

  -- trailers and screenshots, only for a title that has none of that kind
  insert into public.media_assets (media_id, asset_type, path, name, position)
  select r.id, x.kind::public.asset_type, x.path, x.name, x.position
  from jsonb_to_recordset(p_items) as r(id bigint, extras jsonb),
       jsonb_to_recordset(coalesce(r.extras, '[]')) as x(kind text, path text, name text, position smallint)
  where r.id = any(v_ids) and x.kind in ('trailer', 'screenshot')
    and not exists (
      select 1 from public.media_assets a where a.media_id = r.id and a.asset_type::text = x.kind
    )
  on conflict do nothing;

  -- genres, only for a title that has none: the sources name them differently
  insert into public.categories (media_type, name)
  select distinct m.media_type, g.name
  from jsonb_to_recordset(p_items) as r(id bigint, genres jsonb)
  join public.media m on m.id = r.id,
       jsonb_array_elements_text(coalesce(r.genres, '[]')) as g(name)
  where r.id = any(v_ids)
    and not exists (select 1 from public.media_categories mc where mc.media_id = r.id)
  order by 1, 2
  on conflict do nothing;

  insert into public.media_categories (media_id, category_id)
  select r.id, c.id
  from jsonb_to_recordset(p_items) as r(id bigint, genres jsonb)
  join public.media m on m.id = r.id,
       jsonb_array_elements_text(coalesce(r.genres, '[]')) as g(name)
  join public.categories c on c.name = g.name
  where r.id = any(v_ids) and c.media_type = m.media_type
    and not exists (select 1 from public.media_categories mc where mc.media_id = r.id)
  on conflict do nothing;

  -- the other books of a series, for the strip on the details page
  insert into public.series_books (series_id, external_id, title, cover, position)
  select b.series_id, b.external_id, b.title, b.cover, b.position
  from jsonb_to_recordset(p_items) as r(id bigint, strip jsonb),
       jsonb_to_recordset(coalesce(r.strip, '[]'))
         as b(series_id integer, external_id text, title text, cover text, position numeric)
  where r.id = any(v_ids)
  on conflict do nothing;

  insert into public.people (name, photo_path)
  select c.name, max(c.photo)
  from jsonb_to_recordset(p_items) as r(id bigint, credits jsonb),
       jsonb_to_recordset(coalesce(r.credits, '[]')) as c(name text, photo text)
  where r.id = any(v_ids)
  group by c.name
  order by c.name
  on conflict (name) do nothing;

  insert into public.media_credits (media_id, person_id, role, character_name, position)
  select r.id, p.id, c.role::public.credit_role, c.character_name, c.position
  from jsonb_to_recordset(p_items) as r(id bigint, credits jsonb),
       jsonb_to_recordset(coalesce(r.credits, '[]'))
         as c(name text, role text, character_name text, position smallint)
  join public.people p on p.name = c.name
  where r.id = any(v_ids)
    -- two sources can spell one author two ways; the one already saved stays
    and not (c.role = 'author' and exists (
      select 1 from public.media_credits x where x.media_id = r.id and x.role = 'author'
    ))
  on conflict do nothing;

  return v_ids;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."dev_fill_titles"(jsonb) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_fill_titles"(jsonb) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_fill_titles"(jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_fill_titles"(jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_fill_titles"(jsonb) TO "service_role";
