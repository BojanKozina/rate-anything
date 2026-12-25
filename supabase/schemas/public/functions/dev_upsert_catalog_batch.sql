CREATE OR REPLACE FUNCTION public.dev_upsert_catalog_batch (
  p_items      jsonb,
  p_theme_idfs jsonb DEFAULT NULL::jsonb,
  p_theme_axes jsonb DEFAULT NULL::jsonb
)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  item jsonb;
  v_media_id bigint;
  v_cat_id bigint;
  v_theme_id bigint;
  t_rec record;
  g text;
  v_count integer := 0;
begin
  perform public.dev_guard();

  if p_theme_idfs is not null and jsonb_typeof(p_theme_idfs) = 'object' then
    for t_rec in select key as k, (value::real) as idf_val from jsonb_each_text(p_theme_idfs)
    loop
      insert into public.themes (name, canonical, idf, axis)
      values (t_rec.k, true, t_rec.idf_val, coalesce(nullif(p_theme_axes->>t_rec.k, ''), 'plot'))
      on conflict (name) do update
        set canonical = true,
            idf = excluded.idf,
            axis = excluded.axis;
    end loop;
  end if;

  for item in select * from jsonb_array_elements(p_items)
  loop
    insert into public.media (
      media_type, name, summary, release_date,
      external_source, external_id, external_rating, external_rating_count, semantic_hint, feel_line, svd, cf_vec
    )
    values (
      (item->>'media_type')::public.media_type,
      item->>'name',
      nullif(item->>'summary', ''),
      nullif(item->>'release_date', '')::date,
      item->>'external_source',
      item->>'external_id',
      (item->>'external_rating')::real,
      nullif(item->>'external_rating_count', '')::integer,
      nullif(item->>'semantic_hint', ''),
      nullif(item->>'feel_line', ''),
      array(select jsonb_array_elements_text(coalesce(item->'svd', '[]'::jsonb)))::real[],
      nullif(array(select jsonb_array_elements_text(coalesce(item->'cf_vec', '[]'::jsonb)))::real[], '{}'::real[])
    )
    on conflict (external_source, external_id) do update
      set name = excluded.name,
          summary = coalesce(excluded.summary, public.media.summary),
          release_date = coalesce(excluded.release_date, public.media.release_date),
          external_rating = coalesce(excluded.external_rating, public.media.external_rating),
          external_rating_count = coalesce(excluded.external_rating_count, public.media.external_rating_count),
          semantic_hint = coalesce(excluded.semantic_hint, public.media.semantic_hint),
          feel_line = coalesce(excluded.feel_line, public.media.feel_line),
          svd = excluded.svd,
          cf_vec = coalesce(excluded.cf_vec, public.media.cf_vec)
    returning id into v_media_id;

    if coalesce(item->>'cover', '') <> '' and (item->>'cover') not ilike '%nophoto%' then
      insert into public.media_assets (media_id, asset_type, path, position)
      select v_media_id, 'cover'::public.asset_type, item->>'cover', 0
      where not exists (
        select 1 from public.media_assets a
        where a.media_id = v_media_id and a.asset_type = 'cover'
      );
    end if;

    for g in select jsonb_array_elements_text(coalesce(item->'genres', '[]'::jsonb))
    loop
      insert into public.categories (media_type, name)
      values ((item->>'media_type')::public.media_type, g)
      on conflict (media_type, name) do nothing;

      select id into v_cat_id
      from public.categories
      where media_type = (item->>'media_type')::public.media_type and name = g;

      insert into public.media_categories (media_id, category_id)
      values (v_media_id, v_cat_id)
      on conflict (media_id, category_id) do nothing;
    end loop;

    delete from public.media_themes mt
    using public.themes t
    where mt.media_id = v_media_id
      and t.id = mt.theme_id
      and t.canonical = true;

    for t_rec in select key as k, (value::real) as v from jsonb_each_text(coalesce(item->'themes', '{}'::jsonb))
    loop
      insert into public.themes (name, canonical)
      values (t_rec.k, true)
      on conflict (name) do update set canonical = true
      returning id into v_theme_id;

      insert into public.media_themes (media_id, theme_id, accuracy)
      values (v_media_id, v_theme_id, least(1.0::real, greatest(0.0::real, t_rec.v)))
      on conflict (media_id, theme_id) do update
        set accuracy = excluded.accuracy;
    end loop;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."dev_upsert_catalog_batch"(jsonb, jsonb, jsonb) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_upsert_catalog_batch"(jsonb, jsonb, jsonb) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_upsert_catalog_batch"(jsonb, jsonb, jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_upsert_catalog_batch"(jsonb, jsonb, jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_upsert_catalog_batch"(jsonb, jsonb, jsonb) TO "service_role";
