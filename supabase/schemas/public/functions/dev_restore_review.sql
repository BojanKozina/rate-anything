CREATE OR REPLACE FUNCTION public.dev_restore_review (
  rid bigint
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  perform public.dev_guard();
  delete from public.review_removals where review_id = rid and times <= 1;
  update public.review_removals set times = times - 1, lifted_at = now() where review_id = rid;
  insert into public.dev_log (dev_id, action, target_review) values (auth.uid(), 'unsuspend_review', rid);
end $function$;

REVOKE ALL ON FUNCTION "public"."dev_restore_review"(bigint) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_restore_review"(bigint) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_restore_review"(bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_restore_review"(bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_restore_review"(bigint) TO "service_role";
