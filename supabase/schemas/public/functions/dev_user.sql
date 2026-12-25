CREATE OR REPLACE FUNCTION public.dev_user (
  uid uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare out jsonb;
begin
  perform public.dev_guard();
  select jsonb_build_object(
    'id', p.id, 'username', p.username, 'bio', p.profile_bio, 'avatar', p.profile_image_url,
    'color', p.avatar_color, 'visibility', p.visibility, 'email', u.email, 'joined', p.created_at,
    'last_active', greatest(u.last_sign_in_at, (select max(coalesce(s.refreshed_at at time zone 'utc', s.updated_at)) from auth.sessions s where s.user_id = p.id)),
    'devices', (select count(*) from auth.sessions s where s.user_id = p.id),
    'dev', exists (select 1 from public.devs d where d.user_id = p.id),
    'suspended', (select jsonb_build_object('at', su.at, 'reason', su.reason) from public.suspensions su where su.user_id = p.id),
    'ratings', (select count(*) from public.user_media m where m.user_id = p.id and m.rating is not null),
    'shelf_items', (select count(*) from public.shelf_items si join public.shelves s on s.id = si.shelf_id where s.user_id = p.id),
    'friends', (select count(*) from public.follows f where p.id in (f.follower_id, f.followee_id) and f.accepted),
    'favourites', coalesce((select jsonb_agg(jsonb_build_object('title', md.name, 'type', md.media_type) order by f.kind, f.slot)
                            from public.profile_favourites f join public.media md on md.id = f.media_id where f.user_id = p.id), '[]'),
    'shelves', coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'private', s.private,
                                  'items', (select count(*) from public.shelf_items si where si.shelf_id = s.id)) order by s.position)
                         from public.shelves s where s.user_id = p.id), '[]'),
    'reviews', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'title', md.name, 'type', md.media_type, 'rating', r.rating,
                                  'headline', r.title, 'body', r.body, 'at', r.created_at) order by r.created_at desc)
                         from public.reviews r join public.media md on md.id = r.media_id
                         where r.user_id = p.id and btrim(coalesce(r.title, '') || coalesce(r.body, '')) <> '' and not public.review_removed(r.id)), '[]'),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('reason', rp.reason, 'status', rp.status, 'at', rp.created_at) order by rp.created_at desc)
                         from public.reports rp
                         where rp.target_user_id = p.id
                            or rp.target_review_id in (select r.id from public.reviews r where r.user_id = p.id)), '[]')
  ) into out
  from public.profiles p join auth.users u on u.id = p.id
  where p.id = uid;
  return out;
end $function$;

REVOKE ALL ON FUNCTION "public"."dev_user"(uuid) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_user"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_user"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_user"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_user"(uuid) TO "service_role";
