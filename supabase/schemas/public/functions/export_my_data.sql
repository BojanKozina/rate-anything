CREATE OR REPLACE FUNCTION public.export_my_data()
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  with me as (select auth.uid() as id)
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (select jsonb_build_object('username', p.username, 'email', u.email, 'bio', p.profile_bio,
                  'photo', p.profile_image_url, 'colour', p.avatar_color, 'visibility', p.visibility,
                  'friend_requests', p.friend_requests, 'share_activity', p.share_activity,
                  'notification_prefs', p.notification_prefs, 'created_at', p.created_at)
                from public.profiles p join auth.users u on u.id = p.id where p.id = (select id from me)),
    'library', coalesce((select jsonb_agg(jsonb_build_object('title', m.name, 'type', m.media_type, 'status', um.status,
                  'rating', um.rating, 'rated_at', um.rated_at, 'finished_at', um.finished_at, 'added_at', um.created_at)
                  order by um.created_at)
                from public.user_media um join public.media m on m.id = um.media_id where um.user_id = (select id from me)), '[]'),
    'reviews', coalesce((select jsonb_agg(jsonb_build_object('title', m.name, 'type', m.media_type, 'rating', r.rating,
                  'headline', r.title, 'body', r.body, 'spoiler', r.contains_spoiler, 'created_at', r.created_at) order by r.created_at)
                from public.reviews r join public.media m on m.id = r.media_id where r.user_id = (select id from me)), '[]'),
    'shelves', coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'description', s.description, 'private', s.private,
                  'items', coalesce((select jsonb_agg(jsonb_build_object('title', m.name, 'type', m.media_type) order by i.position)
                                     from public.shelf_items i join public.media m on m.id = i.media_id where i.shelf_id = s.id), '[]'))
                  order by s.position)
                from public.shelves s where s.user_id = (select id from me)), '[]'),
    'favourites', coalesce((select jsonb_agg(jsonb_build_object('slot', f.slot, 'title', m.name, 'type', m.media_type) order by f.slot)
                from public.profile_favourites f join public.media m on m.id = f.media_id where f.user_id = (select id from me)), '[]'),
    'friends', coalesce((select jsonb_agg(p.username order by p.username) from public.profiles p
                where p.id in (select public.friend_ids((select id from me)))), '[]'),
    'requests_sent', coalesce((select jsonb_agg(p.username) from public.follows f join public.profiles p on p.id = f.followee_id
                where not f.accepted and f.follower_id = (select id from me)), '[]'),
    'requests_received', coalesce((select jsonb_agg(p.username) from public.follows f join public.profiles p on p.id = f.follower_id
                where not f.accepted and f.followee_id = (select id from me)), '[]'),
    'muted', coalesce((select jsonb_agg(jsonb_build_object('username', p.username, 'since', x.created_at))
                from public.mutes x join public.profiles p on p.id = x.target_id where x.user_id = (select id from me)), '[]'),
    'blocked', coalesce((select jsonb_agg(jsonb_build_object('username', p.username, 'since', x.created_at))
                from public.blocks x join public.profiles p on p.id = x.target_id where x.user_id = (select id from me)), '[]'),
    'left_for_you', coalesce((select jsonb_agg(jsonb_build_object('title', m.name, 'from', p.username, 'note', l.note,
                  'answer', l.answer, 'at', l.created_at) order by l.created_at)
                from public.left_titles l join public.media m on m.id = l.media_id join public.profiles p on p.id = l.from_id
                where l.to_id = (select id from me)), '[]'),
    'left_for_friends', coalesce((select jsonb_agg(jsonb_build_object('title', m.name, 'for', p.username, 'note', l.note,
                  'at', l.created_at) order by l.created_at)
                from public.left_titles l join public.media m on m.id = l.media_id join public.profiles p on p.id = l.to_id
                where l.from_id = (select id from me)), '[]'),
    'series_put_away', coalesce((select jsonb_agg(coalesce((select max(m.series_name) from public.media m where m.series_id = s.series_id),
                  s.series_id::text)) from public.series_put_away s where s.user_id = (select id from me)), '[]'),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('browser', s.user_agent, 'ip', host(s.ip), 'signed_in', s.created_at,
                  'last_used', coalesce(s.refreshed_at::timestamptz, s.updated_at)))
                from auth.sessions s where s.user_id = (select id from me)), '[]')
  );
$function$;

REVOKE ALL ON FUNCTION "public"."export_my_data"() FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."export_my_data"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."export_my_data"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."export_my_data"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."export_my_data"() TO "service_role";
