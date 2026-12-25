CREATE OR REPLACE FUNCTION public.friend_suggestions (
  lim integer DEFAULT 3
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
  select r.* from public.profiles p, lateral public.person_row(p.id, auth.uid()) r
  where p.id in (select public.friend_ids(f) from public.friend_ids(auth.uid()) f)
    and p.id <> auth.uid()
    and r.tie = 'none'
    and not public.blocked_with(p.id)
    and not exists (select 1 from public.suggestion_dismissals d where d.user_id = auth.uid() and d.target_id = p.id)
  order by r.mutual desc, p.username
  limit least(greatest(coalesce(lim, 3), 1), 10);
$function$;

REVOKE ALL ON FUNCTION "public"."friend_suggestions"(integer) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."friend_suggestions"(integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."friend_suggestions"(integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."friend_suggestions"(integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."friend_suggestions"(integer) TO "service_role";
