CREATE OR REPLACE FUNCTION public.answer_left (
  p_id     bigint,
  p_answer text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  update public.left_titles set answer = p_answer where id = p_id and to_id = auth.uid();
  if not found then raise exception 'That one is gone.' using errcode = 'P0002'; end if;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."answer_left"(bigint, text) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."answer_left"(bigint, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."answer_left"(bigint, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."answer_left"(bigint, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."answer_left"(bigint, text) TO "service_role";
