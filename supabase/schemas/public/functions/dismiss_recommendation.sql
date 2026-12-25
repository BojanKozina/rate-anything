CREATE OR REPLACE FUNCTION public.dismiss_recommendation (
  target_media_id bigint,
  target_seed_id  bigint DEFAULT NULL::bigint,
  feedback_kind   text   DEFAULT 'dismiss'::text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  insert into public.recommendation_feedback (user_id, media_id, seed_id, kind)
  values ((select auth.uid()), target_media_id, target_seed_id, feedback_kind)
  on conflict (user_id, media_id) do update
    set seed_id = excluded.seed_id,
        kind = excluded.kind,
        created_at = now();

  delete from public.discover_user_cache
  where user_id = (select auth.uid());
end;
$function$;

REVOKE ALL ON FUNCTION "public"."dismiss_recommendation"(bigint, bigint, text) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dismiss_recommendation"(bigint, bigint, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dismiss_recommendation"(bigint, bigint, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dismiss_recommendation"(bigint, bigint, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dismiss_recommendation"(bigint, bigint, text) TO "service_role";
