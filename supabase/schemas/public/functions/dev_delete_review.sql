CREATE OR REPLACE FUNCTION public.dev_delete_review (
  rid bigint
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  perform public.dev_guard();
  insert into public.dev_log (dev_id, action, target_review, target_user, detail)
  select auth.uid(), 'delete_review', r.id, r.user_id,
         jsonb_build_object('media_id', r.media_id, 'rating', r.rating, 'title', r.title, 'body', r.body,
                            'spoiler', r.contains_spoiler, 'created_at', r.created_at)
  from public.reviews r where r.id = rid;
  delete from public.reviews where id = rid;
end $function$;

REVOKE ALL ON FUNCTION "public"."dev_delete_review"(bigint) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_delete_review"(bigint) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_delete_review"(bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_delete_review"(bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_delete_review"(bigint) TO "service_role";
