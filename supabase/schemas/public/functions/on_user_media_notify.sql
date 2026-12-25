CREATE OR REPLACE FUNCTION public.on_user_media_notify()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  rec record;
begin
  if new.rating is null or new.rating < 4.5 or new.rated_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.rating is not distinct from new.rating and old.rated_at is not distinct from new.rated_at then
    return new;
  end if;
  if coalesce((select share_activity from public.profiles where id = new.user_id), true) = false then
    return new;
  end if;

  for rec in
    select distinct case when f.follower_id = new.user_id then f.followee_id else f.follower_id end as recipient_id
    from public.follows f
    join public.user_media um
      on um.user_id = case when f.follower_id = new.user_id then f.followee_id else f.follower_id end
     and um.media_id = new.media_id
    where f.accepted
      and new.user_id in (f.follower_id, f.followee_id)
  loop
    if public.notif_allowed(rec.recipient_id, new.user_id)
       and public.notif_wants(rec.recipient_id, 'ratings') then
      insert into public.notifications (user_id, actor_id, kind, media_id, rating, created_at)
      values (rec.recipient_id, new.user_id, 'rated', new.media_id, new.rating, new.rated_at)
      on conflict (user_id, kind, actor_id, coalesce(media_id, 0))
      do update set rating = excluded.rating, read_at = null, dismissed_at = null, created_at = excluded.created_at;
    end if;
  end loop;

  return new;
end $function$;

REVOKE ALL ON FUNCTION "public"."on_user_media_notify"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."on_user_media_notify"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."on_user_media_notify"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."on_user_media_notify"() TO "service_role";
