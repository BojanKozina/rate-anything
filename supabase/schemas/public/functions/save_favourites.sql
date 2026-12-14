create or replace function public.save_favourites (favs jsonb)
  returns void language plpgsql security invoker set search_path to '' as $$
begin
  delete from public.profile_favourites where user_id = auth.uid();
  insert into public.profile_favourites (user_id, kind, slot, media_id)
  select auth.uid(), (f->>'kind')::public.media_type, (f->>'slot')::integer, (f->>'mediaId')::bigint
  from jsonb_array_elements(favs) f;
end $$;

revoke all on function public.save_favourites(jsonb) from public, anon;
grant execute on function public.save_favourites(jsonb) to authenticated;
