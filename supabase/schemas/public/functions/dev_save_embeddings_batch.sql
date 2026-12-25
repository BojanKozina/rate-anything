CREATE OR REPLACE FUNCTION public.dev_save_embeddings_batch (
  p_items jsonb
)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public, extensions'
  AS $function$
declare
  v_count integer;
begin
  perform public.dev_guard();
  with rows as (
    select
      (item->>'id')::bigint as id,
      array(select jsonb_array_elements_text(item->'embedding'))::real[]::extensions.vector(384) as emb
    from jsonb_array_elements(p_items) as item
  )
  update public.media m
  set embedding = r.emb
  from rows r
  where m.id = r.id;

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."dev_save_embeddings_batch"(jsonb) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_save_embeddings_batch"(jsonb) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_save_embeddings_batch"(jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_save_embeddings_batch"(jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_save_embeddings_batch"(jsonb) TO "service_role";
