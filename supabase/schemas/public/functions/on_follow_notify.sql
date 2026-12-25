CREATE OR REPLACE FUNCTION public.on_follow_notify()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if tg_op = 'INSERT' then
    if not new.accepted and public.notif_allowed(new.followee_id, new.follower_id)
       and public.notif_wants(new.followee_id, 'requests') then
      insert into public.notifications (user_id, actor_id, kind, created_at)
      values (new.followee_id, new.follower_id, 'request', new.created_at)
      on conflict (user_id, kind, actor_id, coalesce(media_id, 0))
      do update set read_at = null, dismissed_at = null, created_at = excluded.created_at;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not old.accepted and new.accepted then
      delete from public.notifications
      where user_id = new.followee_id and actor_id = new.follower_id and kind = 'request';

      if public.notif_allowed(new.follower_id, new.followee_id)
         and public.notif_wants(new.follower_id, 'requests') then
        insert into public.notifications (user_id, actor_id, kind, created_at)
        values (new.follower_id, new.followee_id, 'accepted', coalesce(new.accepted_at, now()))
        on conflict (user_id, kind, actor_id, coalesce(media_id, 0))
        do update set read_at = null, dismissed_at = null, created_at = excluded.created_at;
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    delete from public.notifications
    where (user_id = old.followee_id and actor_id = old.follower_id and kind = 'request')
       or (user_id = old.follower_id and actor_id = old.followee_id and kind = 'accepted');
    return old;
  end if;

  return null;
end $function$;

REVOKE ALL ON FUNCTION "public"."on_follow_notify"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."on_follow_notify"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."on_follow_notify"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."on_follow_notify"() TO "service_role";
