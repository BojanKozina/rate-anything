CREATE OR REPLACE FUNCTION public.dev_reset_profile (
  uid uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  perform public.dev_guard();
  update public.profiles set profile_bio = null, profile_image_url = null where id = uid;
  delete from public.profile_favourites where user_id = uid;
  insert into public.dev_log (dev_id, action, target_user) values (auth.uid(), 'reset_profile', uid);
end $function$;

REVOKE ALL ON FUNCTION "public"."dev_reset_profile"(uuid) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_reset_profile"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_reset_profile"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_reset_profile"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_reset_profile"(uuid) TO "service_role";
