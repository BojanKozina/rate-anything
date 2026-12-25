CREATE OR REPLACE FUNCTION public.dev_reviews (
  lim integer DEFAULT 40
)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  perform public.dev_guard();
  return coalesce((
    select jsonb_agg(x order by x->>'at' desc) from (
      select jsonb_build_object(
        'id', r.id, 'user_id', r.user_id, 'username', p.username, 'color', p.avatar_color, 'avatar', p.profile_image_url,
        'visibility', p.visibility, 'title', md.name, 'type', md.media_type, 'year', extract(year from md.release_date)::int,
        'rating', r.rating, 'headline', r.title, 'body', r.body, 'spoiler', r.contains_spoiler, 'at', r.created_at,
        'reports', (select count(*) from public.reports rp where rp.target_review_id = r.id),
        'reposted', exists (select 1 from public.review_removals x where x.review_id = r.id and x.lifted_at is not null),
        'report_reasons', coalesce((select jsonb_agg(rp.reason) from public.reports rp where rp.target_review_id = r.id), '[]')
      ) x
      from public.reviews r
      join public.profiles p on p.id = r.user_id
      join public.media md on md.id = r.media_id
      where btrim(coalesce(r.title, '') || coalesce(r.body, '')) <> '' and not public.review_removed(r.id)
      order by r.created_at desc
      limit least(greatest(lim, 1), 200)
    ) t), '[]');
end $function$;

REVOKE ALL ON FUNCTION "public"."dev_reviews"(integer) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_reviews"(integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_reviews"(integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_reviews"(integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_reviews"(integer) TO "service_role";
