create or replace function public.my_settings ()
  returns table(home_layout jsonb, notification_prefs jsonb)
  language sql stable security definer set search_path to '' as $$
    select p.home_layout, p.notification_prefs from public.profiles p where p.id = auth.uid();
  $$;

revoke all on function public.my_settings() from public, anon;
grant execute on function public.my_settings() to authenticated;
