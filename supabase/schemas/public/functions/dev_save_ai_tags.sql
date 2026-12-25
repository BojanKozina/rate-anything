CREATE OR REPLACE FUNCTION public.dev_save_ai_tags (
  p_items jsonb
)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  item jsonb;
  v_id bigint;
  v_count integer := 0;
begin
  perform public.dev_guard();
  for item in select * from jsonb_array_elements(p_items) loop
    v_id := (item->>'id')::bigint;
    if jsonb_typeof(item->'themes') = 'object'
       and exists (select 1 from public.media where id = v_id and (
                     (media_type = 'book' and external_source = 'hardcover' and not from_import)
                     or (media_type = 'movie' and cf_vec is null)
                     or media_type = 'game'))
       and exists (select 1 from jsonb_each_text(item->'themes') t
                   join public.themes th on th.name = t.key and th.canonical) then
      delete from public.media_themes where media_id = v_id;
      insert into public.media_themes (media_id, theme_id, accuracy)
      select v_id, th.id, greatest(0.0, least(1.0, t.value::real))
      from jsonb_each_text(item->'themes') t
      join public.themes th on th.name = t.key and th.canonical;
    end if;
    perform public.apply_genre_themes(array[v_id]);
    -- the model often picks the specific theme and forgets the broad one
    insert into public.media_themes (media_id, theme_id, accuracy)
    select v_id, sf.id, 0.8 from public.themes sf
    where sf.name = 'Science Fiction' and exists (
      select 1 from public.media_themes mt join public.themes t on t.id = mt.theme_id
      where mt.media_id = v_id and mt.accuracy >= 0.8 and t.name in ('Space Opera', 'Aliens & First Contact'))
    on conflict (media_id, theme_id) do nothing;
    update public.media
    set feel_line = coalesce(nullif(trim(item->>'feel_line'), ''), feel_line),
        ai_tagged_at = now(),
        svd = coalesce(public.theme_svd(v_id), svd),
        embedding = null
    where id = v_id;
    v_count := v_count + 1;
  end loop;
  delete from public.discover_user_cache where true;
  return v_count;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."dev_save_ai_tags"(jsonb) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_save_ai_tags"(jsonb) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_save_ai_tags"(jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_save_ai_tags"(jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_save_ai_tags"(jsonb) TO "service_role";
