CREATE OR REPLACE FUNCTION public.dev_suspend (
  uid  uuid,
  why  text,
  note text DEFAULT NULL::text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  perform public.dev_guard();
  if exists (select 1 from public.devs where user_id = uid) then
    raise exception 'Dev accounts can’t be suspended.';
  end if;
  why := coalesce(nullif(btrim(why), ''), public.report_reason(uid, null));
  note := nullif(btrim(note), '');
  insert into public.suspensions (user_id, reason, note, by) values (uid, why, note, auth.uid())
  on conflict (user_id) do update set reason = excluded.reason, note = excluded.note, at = now(), by = excluded.by;
  update auth.users set banned_until = 'infinity' where id = uid;
  delete from auth.sessions where user_id = uid;
  insert into public.dev_log (dev_id, action, target_user, detail)
  values (auth.uid(), 'suspend', uid, jsonb_build_object('reason', why, 'note', note));
end $function$;

REVOKE ALL ON FUNCTION "public"."dev_suspend"(uuid, text, text) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_suspend"(uuid, text, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_suspend"(uuid, text, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_suspend"(uuid, text, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_suspend"(uuid, text, text) TO "service_role";
