drop function if exists public.my_settings();
create or replace function public.my_settings ()
  returns table(home_layout jsonb, notification_prefs jsonb, friend_requests text, share_activity boolean, email text)
  language sql stable security definer set search_path to '' as $$
    select p.home_layout, p.notification_prefs, p.friend_requests, p.share_activity, u.email::text
    from public.profiles p join auth.users u on u.id = p.id where p.id = auth.uid();
  $$;

revoke all on function public.my_settings() from public, anon;
grant execute on function public.my_settings() to authenticated;
