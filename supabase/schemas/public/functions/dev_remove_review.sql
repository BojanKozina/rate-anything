CREATE OR REPLACE FUNCTION public.dev_remove_review (
  rid  bigint,
  why  text,
  note text   DEFAULT NULL::text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  perform public.dev_guard();
  why := coalesce(nullif(btrim(why), ''), public.report_reason(null, rid));
  note := nullif(btrim(note), '');
  insert into public.review_removals (review_id, reason, note, by) values (rid, why, note, auth.uid())
  on conflict (review_id) do update set
    reason = excluded.reason, note = excluded.note, at = now(), by = excluded.by,
    times = public.review_removals.times + case when public.review_removals.lifted_at is null then 0 else 1 end,
    lifted_at = null;
  insert into public.dev_log (dev_id, action, target_review, target_user, detail)
  select auth.uid(), 'suspend_review', rid, r.user_id, jsonb_build_object('reason', why, 'note', note)
  from public.reviews r where r.id = rid;
end $function$;

REVOKE ALL ON FUNCTION "public"."dev_remove_review"(bigint, text, text) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_remove_review"(bigint, text, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_remove_review"(bigint, text, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_remove_review"(bigint, text, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_remove_review"(bigint, text, text) TO "service_role";
