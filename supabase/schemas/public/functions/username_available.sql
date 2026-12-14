create or replace function public.username_available(name text)
  returns boolean
  language sql
  stable
  security definer
  set search_path to ''
  as $function$
  select lower(trim(name)) <> all (array[
           'admin','administrator','rateanything','support','help','about','api',
           'profile','profiles','settings','login','signup','signin','logout',
           'root','me','you','new','search','home','notifications','marketplace'
         ])
     and not exists (
           select 1 from public.profiles p
            where lower(p.username) = lower(trim(name))
              and p.id <> auth.uid()
         );
$function$;

revoke all on function public.username_available(text) from public, anon;
grant execute on function public.username_available(text) to authenticated, service_role;
