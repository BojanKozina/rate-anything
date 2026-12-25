CREATE OR REPLACE FUNCTION public.profile_header (
  name text
)
  RETURNS TABLE (
    id                uuid,
    username          text,
    profile_bio       text,
    profile_image_url text,
    avatar_color      text,
    is_public         boolean,
    blocked           boolean,
    muted             boolean
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select p.id, p.username,
         case when b.user_id is null then p.profile_bio end,
         p.profile_image_url, p.avatar_color, p."public",
         b.user_id is not null,
         exists (select 1 from public.mutes m where m.user_id = auth.uid() and m.target_id = p.id)
    from public.profiles p
    left join public.blocks b on b.user_id = auth.uid() and b.target_id = p.id
   where lower(p.username) = lower(trim(name))
     and not exists (select 1 from public.blocks t where t.user_id = p.id and t.target_id = auth.uid());
$function$;

REVOKE ALL ON FUNCTION "public"."profile_header"(text) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."profile_header"(text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."profile_header"(text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."profile_header"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."profile_header"(text) TO "service_role";
