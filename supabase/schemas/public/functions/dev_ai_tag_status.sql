CREATE OR REPLACE FUNCTION public.dev_ai_tag_status()
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  perform public.dev_guard();
  return jsonb_build_object(
    'pending', (select count(*) from public.media m
                where m.ai_tagged_at is null
                  and (m.feel_line is null
                       or (m.media_type = 'book' and m.external_source = 'hardcover' and not m.from_import)
                       or (m.media_type = 'movie' and m.cf_vec is null)
                       or m.media_type = 'game')),
    'last_run', (select max(ai_tagged_at) from public.media)
  );
end;
$function$;

REVOKE ALL ON FUNCTION "public"."dev_ai_tag_status"() FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_ai_tag_status"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_ai_tag_status"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_ai_tag_status"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_ai_tag_status"() TO "service_role";
