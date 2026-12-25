CREATE OR REPLACE FUNCTION public.leave_title (
  p_to    uuid,
  p_media bigint,
  p_note  text   DEFAULT NULL::text
)
  RETURNS bigint
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  me uuid := auth.uid();
  v_note text := nullif(btrim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g')), '');
  v_id bigint;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if p_to not in (select public.friend_ids(me)) then
    raise exception 'You can only leave things for friends.' using errcode = '42501';
  end if;
  if char_length(v_note) > 100 then raise exception 'Keep the note to 100 characters.' using errcode = '22023'; end if;
  if not exists (select 1 from public.media where id = p_media) then
    raise exception 'That title is gone.' using errcode = 'P0002';
  end if;
  -- only said when their shelf is theirs to see anyway
  if public.can_see_profile(p_to) and exists (
    select 1 from public.user_media where user_id = p_to and media_id = p_media and status = 'finished'
  ) then
    raise exception 'They already finished that one.' using errcode = '22023';
  end if;
  if (select count(*) from public.left_titles where from_id = me and created_at > now() - interval '1 day') >= 50 then
    raise exception 'That’s a lot for one day. Try again tomorrow.' using errcode = '22023';
  end if;

  insert into public.left_titles (from_id, to_id, media_id, note) values (me, p_to, p_media, v_note)
  on conflict do nothing returning id into v_id;
  if v_id is null then raise exception 'You already left them that one.' using errcode = '22023'; end if;

  if public.notif_allowed(p_to, me) and public.notif_wants(p_to, 'left') then
    insert into public.notifications (user_id, actor_id, kind, media_id) values (p_to, me, 'left', p_media)
    on conflict (user_id, kind, actor_id, coalesce(media_id, 0))
    do update set read_at = null, dismissed_at = null, created_at = excluded.created_at;
  end if;
  return v_id;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."leave_title"(uuid, bigint, text) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."leave_title"(uuid, bigint, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."leave_title"(uuid, bigint, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."leave_title"(uuid, bigint, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."leave_title"(uuid, bigint, text) TO "service_role";
