create or replace function public.can_see_profile(target uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path to ''
  as $function$select
    target = auth.uid()
    or exists (select 1 from public."profiles" p
                where p.id = target and p."public")
    or exists (select 1 from public."follows" f
                where f.accepted
                  and ((f.follower_id = auth.uid() and f.followee_id = target)
                    or (f.follower_id = target and f.followee_id = auth.uid())));$function$;

revoke execute on function public.can_see_profile(uuid) from public, anon;
