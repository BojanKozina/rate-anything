-- ============================================================================
-- Audit fixes, 2026-12-12. Idempotent: safe to run again.
-- ============================================================================

-- 1. A followee could repoint their follow row at any user and accept it, making
--    a friendship nobody asked for. The guard existed in schemas/ but never ran.
create or replace function public.follows_ids_frozen ()
  returns trigger language plpgsql set search_path to '' as $$
begin
  if new.follower_id <> old.follower_id or new.followee_id <> old.followee_id then
    raise exception 'follows: the pair cannot be changed, only accepted or removed';
  end if;
  return new;
end $$;
drop trigger if exists follows_ids_frozen on public.follows;
create trigger follows_ids_frozen before update on public.follows
  for each row execute function public.follows_ids_frozen();

-- 6. Usernames from before the shape check have capitals, so every update of those
--    rows failed. Lower-case them (uniqueness is already case-insensitive), then
--    make the check binding for every row.
update public.profiles set username = lower(username) where username <> lower(username);
alter table public.profiles validate constraint profiles_username_shape;

-- 2. hot_takes averaged private users' ratings, and min_raters came from the caller,
--    so min_raters => 1 read one private user's exact score. Only visible raters
--    count now, and never fewer than five.
create or replace function public.hot_takes (
  media text default 'all', min_gap numeric default 1.0, min_raters integer default 20)
  returns table(media_id bigint, title text, kind public.media_type, cover text,
                yours numeric, theirs numeric, raters integer, harsher boolean, beat integer)
  language sql stable security definer set search_path to '' as $$
    with mine as (
      select um.media_id, um.rating
      from public.user_media um
      where um.user_id = auth.uid() and um.rating is not null
    ),
    seen as (
      select um.media_id, um.rating
      from public.user_media um
      join mine on mine.media_id = um.media_id
      where um.user_id <> auth.uid() and um.rating is not null
        and public.can_see_profile(um.user_id)
    ),
    others as (
      select s.media_id, avg(s.rating)::numeric(4,2) as avg_rating, count(*)::integer as raters
      from seen s group by s.media_id
    )
    select m.id, m.name, m.media_type,
           (select a.path from public.media_assets a
             where a.media_id = m.id and a.asset_type = 'cover'
             order by a."position", a.id limit 1),
           mine.rating, others.avg_rating, others.raters,
           mine.rating < others.avg_rating,
           (select (100.0 * count(*) / nullif(others.raters, 0))::integer
              from seen s2
             where s2.media_id = m.id
               -- harsher: most scored it higher than you; kinder: most scored it lower
               and case when mine.rating < others.avg_rating
                        then s2.rating > mine.rating
                        else s2.rating < mine.rating end)
    from mine
    join others on others.media_id = mine.media_id
    join public.media m on m.id = mine.media_id
    where others.raters >= greatest(min_raters, 5)
      and abs(mine.rating - others.avg_rating) >= min_gap
      and (media = 'all' or m.media_type::text = media)
    order by abs(mine.rating - others.avg_rating) desc
    limit 10;
  $$;

-- 3. profiles_read returned whole rows, so anyone allowed to see a profile also read
--    its names, notification settings and home layout. Others get the public columns;
--    your own private ones come from my_settings().
revoke select on public.profiles from anon, authenticated;
grant select (id, username, profile_bio, profile_image_url, public, created_at, avatar_color)
  on public.profiles to authenticated;

create or replace function public.my_settings ()
  returns table(home_layout jsonb, notification_prefs jsonb)
  language sql stable security definer set search_path to '' as $$
    select p.home_layout, p.notification_prefs from public.profiles p where p.id = auth.uid();
  $$;
revoke all on function public.my_settings() from public, anon;
grant execute on function public.my_settings() to authenticated;

-- 5. Smaller hardening.
alter view public.profile_names set (security_invoker = true);
alter function public.friend_highlights(integer, integer) set search_path to '';
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.set_follow_acceptance() from public, anon, authenticated;
revoke execute on function public.follows_stamp_acceptance() from public, anon, authenticated;
revoke execute on function public.follows_ids_frozen() from public, anon, authenticated;
revoke execute on function public.can_see_profile(uuid) from public, anon;

-- 14. Performance: auth.uid() once per query instead of once per row.
alter policy profiles_update_own on public.profiles
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
alter policy user_media_write_own on public.user_media
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy reviews_write_own on public.reviews
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy follows_read on public.follows
  using (follower_id = (select auth.uid()) or followee_id = (select auth.uid()));
alter policy follows_request on public.follows with check (follower_id = (select auth.uid()));
alter policy follows_decide on public.follows
  using (followee_id = (select auth.uid())) with check (followee_id = (select auth.uid()));
alter policy follows_drop on public.follows
  using (follower_id = (select auth.uid()) or followee_id = (select auth.uid()));
alter policy profile_favourites_write on public.profile_favourites
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy notification_seen_own on public.notification_seen
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create index if not exists profile_favourites_media_idx on public.profile_favourites (kind, media_id);
create index if not exists user_media_cover_idx on public.user_media (media_id, cover_asset_id);

-- 7. Top 4 was saved as delete-all then insert, so a failed insert lost every pick.
--    One function call is one transaction: both happen or neither does.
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
