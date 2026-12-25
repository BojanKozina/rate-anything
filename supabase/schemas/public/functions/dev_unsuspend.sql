CREATE OR REPLACE FUNCTION public.dev_unsuspend (
  uid uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  perform public.dev_guard();
  delete from public.suspensions where user_id = uid;
  update auth.users set banned_until = null where id = uid;
  insert into public.dev_log (dev_id, action, target_user) values (auth.uid(), 'unsuspend', uid);
end $function$;

REVOKE ALL ON FUNCTION "public"."dev_unsuspend"(uuid) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_unsuspend"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_unsuspend"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_unsuspend"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_unsuspend"(uuid) TO "service_role";
