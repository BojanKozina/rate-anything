CREATE OR REPLACE FUNCTION public.keep_media_titles()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  insert into public.media_titles (media_id, media_type, name, series_name, series_position)
  values (new.id, new.media_type, new.name, new.series_name, new.series_position)
  on conflict (media_id) do update
    set media_type = excluded.media_type, name = excluded.name,
        series_name = excluded.series_name, series_position = excluded.series_position;
  return null;
end $function$;

REVOKE ALL ON FUNCTION "public"."keep_media_titles"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."keep_media_titles"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."keep_media_titles"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."keep_media_titles"() TO "service_role";
