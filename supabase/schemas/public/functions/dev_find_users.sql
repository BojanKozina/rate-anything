CREATE OR REPLACE FUNCTION public.dev_find_users (
  q text
)
  RETURNS TABLE (
    id          uuid,
    username    text,
    avatar      text,
    color       text,
    joined      timestamp with time zone,
    email       text,
    shelf_items bigint,
    suspended   boolean,
    dev         boolean
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  needle text := btrim(ltrim(btrim(coalesce(q, '')), '@'));
  esc_needle text := replace(replace(replace(needle, '\', '\\'), '%', '\%'), '_', '\_');
begin
  perform public.dev_guard();
  return query
    select p.id, p.username, p.profile_image_url, p.avatar_color, p.created_at, u.email::text,
           (select count(*) from public.shelf_items si join public.shelves s on s.id = si.shelf_id where s.user_id = p.id),
           exists (select 1 from public.suspensions su where su.user_id = p.id),
           exists (select 1 from public.devs d where d.user_id = p.id)
    from public.profiles p join auth.users u on u.id = p.id
    where needle = ''
       or p.username ilike ('%' || esc_needle || '%') escape '\'
       or u.email ilike ('%' || esc_needle || '%') escape '\'
    order by lower(p.username) = lower(needle) desc, p.created_at desc
    limit 20;
end $function$;

REVOKE ALL ON FUNCTION "public"."dev_find_users"(text) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_find_users"(text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_find_users"(text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_find_users"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_find_users"(text) TO "service_role";
