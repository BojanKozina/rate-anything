create or replace function public.follows_stamp_acceptance()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
  as $function$
  begin
    -- Set here rather than trusted from the client: follows_decide lets the followee
    -- write this row, and a date they chose could put the event anywhere in the feed.
    if new.accepted and not old.accepted then
      new.accepted_at := now();
    elsif not new.accepted then
      new.accepted_at := null;
    else
      new.accepted_at := old.accepted_at;
    end if;
    return new;
  end;
  $function$;

revoke execute on function public.follows_stamp_acceptance() from public, anon, authenticated;
