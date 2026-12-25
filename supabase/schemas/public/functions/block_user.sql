CREATE OR REPLACE FUNCTION public.block_user (
  target uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if target = me then raise exception 'You can’t block yourself.' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = target) then
    raise exception 'No such person.' using errcode = 'P0002';
  end if;
  insert into public.blocks (user_id, target_id, prior)
  values (me, target, jsonb_build_object(
    'muted', exists (select 1 from public.mutes where user_id = me and target_id = target),
    'follows', coalesce((select jsonb_agg(to_jsonb(f)) from public.follows f
                          where (f.follower_id = me and f.followee_id = target)
                             or (f.follower_id = target and f.followee_id = me)), '[]'::jsonb)))
  on conflict do nothing;
  delete from public.follows
   where (follower_id = me and followee_id = target) or (follower_id = target and followee_id = me);
  delete from public.mutes where user_id = me and target_id = target;
  delete from public.notifications
   where (user_id = me and actor_id = target) or (user_id = target and actor_id = me);
end;$function$;

REVOKE ALL ON FUNCTION "public"."block_user"(uuid) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."block_user"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."block_user"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."block_user"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."block_user"(uuid) TO "service_role";
