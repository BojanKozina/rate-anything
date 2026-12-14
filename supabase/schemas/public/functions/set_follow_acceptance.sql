create or replace function public.set_follow_acceptance()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
  as $function$begin
  new.accepted := false;
  return new;
end;$function$;

revoke execute on function public.set_follow_acceptance() from public, anon, authenticated;
