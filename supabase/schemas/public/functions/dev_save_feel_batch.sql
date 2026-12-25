CREATE OR REPLACE FUNCTION public.dev_save_feel_batch (
  p_items jsonb
)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  v_count integer;
begin
  perform public.dev_guard();
  with rows as (
    select
      (item->>'id')::bigint as id,
      nullif(trim(item->>'feel_line'), '') as feel_line
    from jsonb_array_elements(p_items) as item
  )
  update public.media m
  set feel_line = r.feel_line,
      embedding = null
  from rows r
  where m.id = r.id
    and r.feel_line is not null;

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."dev_save_feel_batch"(jsonb) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_save_feel_batch"(jsonb) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_save_feel_batch"(jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_save_feel_batch"(jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_save_feel_batch"(jsonb) TO "service_role";
