CREATE OR REPLACE FUNCTION public.person_row (
  pid uuid,
  me  uuid
)
  RETURNS TABLE (
    id                uuid,
    username          text,
    avatar_color      text,
    profile_image_url text,
    mutual            integer,
    tie               text
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select p.id, p.username, p.avatar_color, p.profile_image_url,
    (select count(*)::int from public.friend_ids(p.id) a join public.friend_ids(me) b on a = b),
    case
      when p.id = me then 'me'
      when exists (select 1 from public.follows f where f.accepted
                    and ((f.follower_id = me and f.followee_id = p.id) or (f.follower_id = p.id and f.followee_id = me))) then 'friends'
      when exists (select 1 from public.follows f where not f.accepted and f.follower_id = me and f.followee_id = p.id) then 'sent'
      when exists (select 1 from public.follows f where not f.accepted and f.follower_id = p.id and f.followee_id = me) then 'received'
      else 'none'
    end
  from public.profiles p where p.id = pid;
$function$;

REVOKE ALL ON FUNCTION "public"."person_row"(uuid, uuid) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."person_row"(uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."person_row"(uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."person_row"(uuid, uuid) TO "service_role";
