CREATE OR REPLACE FUNCTION public.save_media_ml (
  p_media_id      bigint,
  p_themes        jsonb,
  p_svd           real[] DEFAULT NULL::real[],
  p_embedding     real[] DEFAULT NULL::real[],
  p_semantic_hint text   DEFAULT NULL::text,
  p_cf_vec        real[] DEFAULT NULL::real[],
  p_feel_line     text   DEFAULT NULL::text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public, extensions'
  AS $function$
declare
  rec record;
  v_theme_id bigint;
begin
  -- a book that absorbed its imported twin keeps the import's richer data
  if exists (select 1 from public.media where id = p_media_id and (from_import or (ai_tagged_at is not null and media_type in ('book', 'movie', 'game')))) then
    return;
  end if;

  update public.media
  set svd = coalesce(p_svd, svd),
      cf_vec = coalesce(p_cf_vec, cf_vec),
      embedding = coalesce(p_embedding::extensions.vector(384), embedding),
      semantic_hint = coalesce(nullif(p_semantic_hint, ''), semantic_hint),
      feel_line = coalesce(nullif(p_feel_line, ''), feel_line)
  where id = p_media_id;

  if p_themes is not null and jsonb_typeof(p_themes) = 'object' then
    for rec in
      select key as theme_name, greatest(0.0, least(1.0, value::real)) as acc
      from jsonb_each_text(p_themes)
    loop
      insert into public.themes (name, canonical)
      values (rec.theme_name, true)
      on conflict (name) do update set canonical = true
      returning id into v_theme_id;

      insert into public.media_themes (media_id, theme_id, accuracy)
      values (p_media_id, v_theme_id, rec.acc)
      on conflict (media_id, theme_id) do update
        set accuracy = greatest(public.media_themes.accuracy, excluded.accuracy);
    end loop;
  end if;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."save_media_ml"(bigint, jsonb, real[], real[], text, real[], text) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."save_media_ml"(bigint, jsonb, real[], real[], text, real[], text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."save_media_ml"(bigint, jsonb, real[], real[], text, real[], text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."save_media_ml"(bigint, jsonb, real[], real[], text, real[], text) TO "service_role";
