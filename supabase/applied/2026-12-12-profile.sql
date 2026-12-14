-- ============================================================================
-- Profile page: friends, Top 4, avatar colours, username rules.
--
-- Run this whole file once in the SQL editor. It is idempotent: every statement
-- is guarded, so re-running it changes nothing.
--
-- Two behaviour changes to read before running:
--   1. Following someone public no longer accepts on the spot. Every follow is
--      now a friend request, and a friendship is one accepted row read from
--      either side. Rows that are already accepted stay friendships.
--   2. Usernames become case-insensitively unique and have to look like a
--      handle. The check is NOT VALID, so rows already in the table are left
--      alone until something updates them.
-- ============================================================================

-- ---------------------------------------------------------------- avatar colour
-- Null means "derive one from the username", which is what every row that
-- predates the picker gets. The six keys are the swatches in the editor.
alter table public.profiles
  add column if not exists avatar_color text;

do $$ begin
  alter table public.profiles
    add constraint profiles_avatar_color_check
    check (avatar_color is null or avatar_color in ('coral','lilac','sky','mint','sun','ember'));
exception when duplicate_object then null; end $$;

-- ------------------------------------------------------------------- usernames
-- Case-insensitive uniqueness. @Sam and @sam are one handle, and the profile URL
-- is matched case-insensitively, so two rows differing only in case would make
-- the lookup ambiguous. Fails loudly if such a pair already exists — which is
-- the honest outcome: one of them has to be renamed by hand.
create unique index if not exists profiles_username_lower_key
  on public.profiles (lower(username));

-- What the editor allows, as a constraint rather than only a guard in the UI:
-- anyone signed in can post straight to the API. NOT VALID so existing rows are
-- grandfathered; any update to a profile row has to satisfy it from then on.
do $$ begin
  alter table public.profiles
    add constraint profiles_username_shape
    check (username ~ '^[a-z0-9](?:[a-z0-9._]{1,18}[a-z0-9])$') not valid;
exception when duplicate_object then null; end $$;

-- The fallback handles were the reason the constraint above could not simply be
-- validated: an email local part can hold anything, and the last resort was a
-- raw uuid, which is 36 characters. Both are now shaped like handles.
create or replace function public.handle_new_user()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
  as $function$
declare
  base text;
begin
  base := lower(coalesce(
    nullif(new.raw_user_meta_data ->> 'username', ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    ''
  ));
  base := regexp_replace(base, '[^a-z0-9._]', '', 'g');
  base := regexp_replace(base, '^[._]+|[._]+$', '', 'g');
  base := left(base, 20);

  if char_length(base) < 3 then
    base := 'user' || left(replace(new.id::text, '-', ''), 10);
  end if;

  -- Two people whose emails share a local part would collide on the index above
  -- and the signup would fail. The uuid prefix is what makes it theirs.
  if exists (select 1 from public.profiles p where lower(p.username) = base) then
    base := left(base, 14) || left(replace(new.id::text, '-', ''), 5);
  end if;

  insert into public.profiles (id, username) values (new.id, base);
  return new;
end;$function$;

-- The live check behind the username field. Case-insensitive, excludes the
-- caller's own current handle, and keeps the names the app needs for itself.
-- SECURITY DEFINER because a private profile's row is unreadable to the asker,
-- and "no row" would read as available.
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

-- --------------------------------------------------------------- locked header
-- A private profile is unreadable to a stranger, but the locked panel still has
-- to name whose profile it is and offer the Add friend button. These five
-- columns are what a non-friend is allowed to see, and this function is the
-- only way to see them — the profiles table itself stays behind can_see_profile.
--
-- Also the username -> id lookup the /@name route needs, so the page resolves a
-- handle and gets its header in one round trip.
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

-- ----------------------------------------------------------------- friendships
-- One accepted row is a friendship, whichever way round it was asked. Without
-- the second arm, accepting a request let the asker in but not the accepter.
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

-- Every follow is now a request. A public profile used to accept on the spot,
-- which left no Requested state and made "friends" something you could become
-- without the other person agreeing. Acceptance is still never a value the
-- client sends: that is the whole reason this trigger exists.
create or replace function public.set_follow_acceptance()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
  as $function$begin
  new.accepted := false;
  return new;
end;$function$;

-- ------------------------------------------------------------------- top 4
-- The composite FK is what keeps a movie out of the Games column: kind has to
-- match the media row's own type. Same trick user_media uses for its cover.
create unique index if not exists media_id_type_key
  on public.media (id, media_type);

create table if not exists public.profile_favourites (
  user_id    uuid              not null,
  kind       public.media_type not null,
  -- 0-3: four slots per column, in the order they are shown.
  slot       smallint          not null,
  media_id   bigint            not null,
  created_at timestamptz       not null default now(),
  constraint profile_favourites_pkey primary key (user_id, kind, slot),
  constraint profile_favourites_slot_check check (slot between 0 and 3),
  constraint profile_favourites_once unique (user_id, kind, media_id),
  constraint profile_favourites_user_fkey foreign key (user_id)
    references public.profiles(id) on delete cascade,
  constraint profile_favourites_media_fkey foreign key (media_id, kind)
    references public.media(id, media_type) on delete cascade
);

alter table public.profile_favourites enable row level security;

-- Readable exactly as far as the rest of the profile is: a private stranger's
-- Top 4 must not come back from the API at all.
drop policy if exists profile_favourites_read on public.profile_favourites;
create policy profile_favourites_read on public.profile_favourites
  for select to authenticated
  using (public.can_see_profile(user_id));

drop policy if exists profile_favourites_write on public.profile_favourites;
create policy profile_favourites_write on public.profile_favourites
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update, delete on table public.profile_favourites to authenticated, service_role;
