CREATE OR REPLACE FUNCTION public.find_people (
  q text
)
  RETURNS TABLE (
    id                uuid,
    username          text,
    avatar_color      text,
    profile_image_url text,
    mutual            integer,
    tie               text
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  needle text := lower(btrim(coalesce(q, '')));
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if char_length(needle) < 2 then return; end if;
  if char_length(needle) > 20 then raise exception 'Search is up to 20 characters.' using errcode = '22023'; end if;
  -- usernames are [a-z0-9._]; anything else can't match, and LIKE wildcards are escaped
  needle := replace(replace(replace(needle, '\', '\\'), '%', '\%'), '_', '\_');
  return query
    select r.* from public.profiles p, lateral public.person_row(p.id, me) r
    where p.username like '%' || needle || '%'
      and p.id <> me
      and p.id not in (select public.friend_ids(me))
      and not public.blocked_with(p.id)
    order by (p.username like needle || '%') desc, r.mutual desc, p.username
    limit 20;
end $function$;

REVOKE ALL ON FUNCTION "public"."find_people"(text) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."find_people"(text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."find_people"(text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."find_people"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."find_people"(text) TO "service_role";
