CREATE OR REPLACE FUNCTION public.save_catalog_item (
  p_item     jsonb,
  p_media_id bigint DEFAULT NULL::bigint
)
  RETURNS bigint
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  v_id bigint := p_media_id;
  v_new boolean := false;
  v_type public.media_type := (p_item->>'media_type')::public.media_type;
begin
  if v_id is null then
    insert into public.media (media_type, name, external_source, external_id)
    values (v_type, p_item->>'name', p_item->>'external_source', p_item->>'external_id')
    on conflict (external_source, external_id) do nothing
    returning id into v_id;
    v_new := v_id is not null;
    if not v_new then
      select id into v_id from public.media
      where external_source = p_item->>'external_source' and external_id = p_item->>'external_id';
    end if;
  end if;

  -- blanks are filled; what a title already has stays, except the source's own current score
  update public.media m
  set summary = coalesce(nullif(m.summary, ''), nullif(trim(r.summary), '')),
      release_date = coalesce(m.release_date, r.release_date),
      external_rating = coalesce(m.external_rating, r.rating),
      external_rating_count = coalesce(m.external_rating_count, r.rating_count),
      source_rating = coalesce(r.rating, m.source_rating),
      source_rating_count = coalesce(r.rating_count, m.source_rating_count),
      series_id = coalesce(m.series_id, r.series_id),
      series_name = coalesce(nullif(m.series_name, ''), r.series_name),
      series_position = coalesce(m.series_position, r.series_position),
      series_count = coalesce(m.series_count, r.series_count)
  from jsonb_to_record(p_item) as r(summary text, release_date date, rating real, rating_count integer,
       series_id integer, series_name text, series_position numeric, series_count integer)
  where m.id = v_id;
  if not found then raise exception 'title % not found', v_id; end if;

  -- pictures it already has keep their place, so the main cover never changes; new ones go after
  insert into public.media_assets (media_id, asset_type, path, name, position)
  select v_id, a.kind::public.asset_type, a.path, a.name,
         a.position + coalesce((select max(x.position) + 1 from public.media_assets x
                                where x.media_id = v_id and x.asset_type = a.kind::public.asset_type), 0)
  from jsonb_to_recordset(p_item->'assets') as a(kind text, path text, name text, position smallint)
  where a.path <> ''
  order by a.kind, a.position
  on conflict (media_id, asset_type, path) do nothing;

  insert into public.categories (media_type, name)
  select distinct v_type, g from jsonb_array_elements_text(p_item->'genres') g order by 2
  on conflict (media_type, name) do nothing;
  insert into public.media_categories (media_id, category_id)
  select v_id, c.id from public.categories c
  where c.media_type = v_type and c.name in (select jsonb_array_elements_text(p_item->'genres'))
  on conflict do nothing;

  insert into public.people (name, photo_path)
  select c.name, max(c.photo) from jsonb_to_recordset(p_item->'credits') as c(name text, photo text)
  group by c.name order by c.name
  on conflict (name) do nothing;
  insert into public.media_credits (media_id, person_id, role, character_name, position)
  select v_id, p.id, c.role::public.credit_role, c.character_name, c.position
  from jsonb_to_recordset(p_item->'credits') as c(name text, role text, character_name text, position smallint)
  join public.people p on p.name = c.name
  -- two sources can spell one author two ways; the one already saved stays
  where not (c.role = 'author' and exists (
    select 1 from public.media_credits x where x.media_id = v_id and x.role = 'author'))
  on conflict do nothing;

  -- the other books of a series, for the strip on the details page
  insert into public.series_books (series_id, external_id, title, cover, position)
  select (p_item->>'series_id')::integer, b.external_id, b.title, b.cover, b.position
  from jsonb_to_recordset(p_item->'strip') as b(external_id text, title text, cover text, position numeric)
  order by b.external_id
  on conflict (series_id, external_id) do nothing;

  -- a title that already has themes keeps them: they came from the import or the weekly run
  if v_new then
    perform public.save_media_ml(v_id, p_item->'themes',
      array(select jsonb_array_elements_text(p_item->'svd')::real), null, p_item->>'semantic_hint');
  end if;

  perform public.merge_genome_twin(v_id);
  return v_id;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."save_catalog_item"(jsonb, bigint) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."save_catalog_item"(jsonb, bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."save_catalog_item"(jsonb, bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."save_catalog_item"(jsonb, bigint) TO "service_role";
