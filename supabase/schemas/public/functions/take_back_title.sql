CREATE OR REPLACE FUNCTION public.take_back_title (
  p_id bigint
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare r public.left_titles;
begin
  delete from public.left_titles
  where id = p_id and from_id = auth.uid() and created_at > now() - interval '10 minutes'
  returning * into r;
  if r.id is null then raise exception 'Too late to undo that.' using errcode = '22023'; end if;
  delete from public.notifications
  where user_id = r.to_id and actor_id = r.from_id and kind = 'left' and media_id = r.media_id;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."take_back_title"(bigint) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."take_back_title"(bigint) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."take_back_title"(bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."take_back_title"(bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."take_back_title"(bigint) TO "service_role";
