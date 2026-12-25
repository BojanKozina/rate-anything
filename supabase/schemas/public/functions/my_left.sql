CREATE OR REPLACE FUNCTION public.my_left()
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  with me as (select auth.uid() as id),
  pals as (select f as id from public.friend_ids((select id from me)) f),
  rows as (
    select l.*, l.to_id = (select id from me) as inbox,
           case when l.to_id = (select id from me) then l.from_id else l.to_id end as pal
    from public.left_titles l
    where (select id from me) in (l.from_id, l.to_id)
  ),
  full_rows as (
    select r.inbox, r.created_at, r.id, jsonb_build_object(
      'id', r.id, 'note', r.note, 'at', r.created_at,
      'friend', jsonb_build_object('id', p.id, 'username', p.username, 'photo', p.profile_image_url, 'colour', p.avatar_color),
      'media', jsonb_build_object('id', m.id, 'title', m.name, 'type', m.media_type,
        'year', coalesce(to_char(m.release_date, 'YYYY'), ''),
        'cover', (select a.path from public.media_assets a where a.media_id = m.id and a.asset_type = 'cover'
                  order by a.position, a.id limit 1)),
      'rating', case when seen.ok then um.rating end,
      'state', case
        when r.inbox then coalesce(r.answer, 'new')
        when um.status = 'finished' and seen.ok then 'done'
        when um.status = 'in_progress' and seen.ok then 'doing'
        when r.answer in ('kept', 'known') then r.answer
        -- "not for me" looks exactly like waiting
        else 'new' end
    ) as j
    from rows r
    join pals on pals.id = r.pal
    join public.profiles p on p.id = r.pal
    join public.media m on m.id = r.media_id
    cross join lateral (select public.can_see_profile(r.pal) as ok) seen
    -- the friend's own row: what they gave it, or how far they got
    left join public.user_media um on um.user_id = r.pal and um.media_id = r.media_id
    where not r.inbox
       or (coalesce(r.answer, 'kept') = 'kept'
           and not exists (select 1 from public.mutes x where x.user_id = r.to_id and x.target_id = r.from_id))
  )
  select jsonb_build_object(
    'inbox', coalesce((select jsonb_agg(j order by created_at desc, id desc) from full_rows where inbox), '[]'),
    'sent', coalesce((select jsonb_agg(j order by created_at desc, id desc) from full_rows where not inbox), '[]')
  );
$function$;

REVOKE ALL ON FUNCTION "public"."my_left"() FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."my_left"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."my_left"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."my_left"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."my_left"() TO "service_role";
