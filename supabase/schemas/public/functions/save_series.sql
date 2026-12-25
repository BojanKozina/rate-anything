CREATE OR REPLACE FUNCTION public.save_series (
  p_items jsonb
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  SET statement_timeout TO '25s'
  AS $function$
begin
  update public.media m
  set series_id = r.series_id, series_name = r.name, series_position = r.position,
      series_count = nullif(jsonb_array_length(r.parts), 0), series_checked_at = now()
  from jsonb_to_recordset(p_items) as r(media_id bigint, series_id integer, name text, position numeric, parts jsonb)
  where m.id = r.media_id and m.media_type in ('game', 'movie');

  -- parts come and go (a rumour is cancelled), so the stored list becomes exactly the new one
  delete from public.series_books b
  using jsonb_to_recordset(p_items) as r(series_id integer, parts jsonb)
  where b.series_id = r.series_id and r.series_id >= 1000000000
    and not exists (select 1 from jsonb_array_elements(r.parts) p where p->>'external_id' = b.external_id);

  insert into public.series_books (series_id, external_id, title, cover, position, release_date)
  select distinct on (r.series_id, p.external_id) r.series_id, p.external_id, p.title, p.cover, p.position, p.release_date
  from jsonb_to_recordset(p_items) as r(series_id integer, parts jsonb),
       jsonb_to_recordset(r.parts) as p(external_id text, title text, cover text, position numeric, release_date date)
  where r.series_id >= 1000000000
  order by r.series_id, p.external_id
  on conflict (series_id, external_id) do update
    set title = excluded.title, cover = excluded.cover, position = excluded.position, release_date = excluded.release_date;

  -- a part that moved up or down takes the titles already saved with it
  update public.media m
  set series_position = b.position
  from public.series_books b, jsonb_to_recordset(p_items) as r(series_id integer)
  where b.series_id = r.series_id and m.series_id = b.series_id and m.external_id = b.external_id
    and m.media_type in ('game', 'movie') and m.series_position is distinct from b.position;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."save_series"(jsonb) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."save_series"(jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."save_series"(jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."save_series"(jsonb) TO "service_role";
