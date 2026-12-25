CREATE OR REPLACE FUNCTION public.my_hidden()
  RETURNS TABLE (
    kind              text,
    id                uuid,
    username          text,
    avatar_color      text,
    profile_image_url text,
    since             timestamp with time zone
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select 'mute', p.id, p.username, p.avatar_color, p.profile_image_url, m.created_at
    from public.mutes m join public.profiles p on p.id = m.target_id where m.user_id = auth.uid()
  union all
  select 'block', p.id, p.username, p.avatar_color, p.profile_image_url, b.created_at
    from public.blocks b join public.profiles p on p.id = b.target_id where b.user_id = auth.uid()
  order by 6 desc;
$function$;

REVOKE ALL ON FUNCTION "public"."my_hidden"() FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."my_hidden"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."my_hidden"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."my_hidden"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."my_hidden"() TO "service_role";
