CREATE OR REPLACE FUNCTION public.undo_block (
  target uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare me uuid := auth.uid(); b public.blocks; f jsonb;
begin
  delete from public.blocks where user_id = me and target_id = target
    and created_at > now() - interval '10 minutes'
  returning * into b;
  if b.user_id is null then raise exception 'Too late to undo that.' using errcode = '22023'; end if;
  -- the insert trigger would mark a restored friendship as only requested
  perform set_config('app.restoring_follow', '1', true);
  for f in select * from jsonb_array_elements(b.prior -> 'follows') loop
    insert into public.follows (follower_id, followee_id, created_at, accepted, accepted_at)
    values ((f->>'follower_id')::uuid, (f->>'followee_id')::uuid, (f->>'created_at')::timestamptz,
            (f->>'accepted')::boolean, (f->>'accepted_at')::timestamptz)
    on conflict do nothing;
  end loop;
  perform set_config('app.restoring_follow', '0', true);
  if (b.prior->>'muted')::boolean then
    insert into public.mutes (user_id, target_id) values (me, target) on conflict do nothing;
  end if;
end;$function$;

REVOKE ALL ON FUNCTION "public"."undo_block"(uuid) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."undo_block"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."undo_block"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."undo_block"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."undo_block"(uuid) TO "service_role";
