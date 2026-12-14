create or replace function public.profile_header(name text)
  returns table (
    id uuid,
    username text,
    profile_bio text,
    profile_image_url text,
    avatar_color text,
    is_public boolean
  )
  language sql
  stable
  security definer
  set search_path to ''
  as $function$
  select p.id, p.username, p.profile_bio, p.profile_image_url, p.avatar_color, p."public"
    from public.profiles p
   where lower(p.username) = lower(trim(name));
$function$;

revoke all on function public.profile_header(text) from public, anon;
grant execute on function public.profile_header(text) to authenticated, service_role;
