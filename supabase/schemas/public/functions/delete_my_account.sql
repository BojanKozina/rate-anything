CREATE OR REPLACE FUNCTION public.delete_my_account (
  confirm_username text,
  pw               text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles p where p.id = me and p.username = lower(btrim(confirm_username))) then
    raise exception 'That username doesn’t match.' using errcode = '22023';
  end if;
  if not public.password_ok(pw) then
    raise exception 'That password isn’t right.' using errcode = '28P01';
  end if;
  delete from auth.users where id = me;
end $function$;

REVOKE ALL ON FUNCTION "public"."delete_my_account"(text, text) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."delete_my_account"(text, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."delete_my_account"(text, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."delete_my_account"(text, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."delete_my_account"(text, text) TO "service_role";
