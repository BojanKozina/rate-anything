CREATE OR REPLACE FUNCTION public.dev_embedding_status()
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  perform public.dev_guard();
  return (
    select jsonb_build_object(
      'total', count(*)::integer,
      'embedded', count(*) filter (where embedding is not null)::integer,
      'with_hint', count(*) filter (where semantic_hint is not null)::integer,
      'with_feel', count(*) filter (where feel_line is not null)::integer
    )
    from public.media
  );
end;
$function$;

REVOKE ALL ON FUNCTION "public"."dev_embedding_status"() FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_embedding_status"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_embedding_status"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_embedding_status"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_embedding_status"() TO "service_role";
