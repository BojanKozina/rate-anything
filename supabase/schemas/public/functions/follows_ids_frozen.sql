create or replace function public.follows_ids_frozen ()
  returns trigger language plpgsql set search_path to '' as $$
begin
  if new.follower_id <> old.follower_id or new.followee_id <> old.followee_id then
    raise exception 'follows: the pair cannot be changed, only accepted or removed';
  end if;
  return new;
end $$;

revoke execute on function public.follows_ids_frozen() from public, anon, authenticated;
