-- The composite FK is what keeps a movie out of the Games column: kind has to
-- match the media row's own type (media_id_type_key on media).
create table public.profile_favourites (
  user_id    uuid              not null,
  kind       public.media_type not null,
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

create index profile_favourites_media_idx on public.profile_favourites (media_id, kind);

-- Readable exactly as far as the rest of the profile is.
create policy profile_favourites_read on public.profile_favourites
  for select to authenticated
  using (public.can_see_profile(user_id));

create policy profile_favourites_insert_own on public.profile_favourites for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy profile_favourites_update_own on public.profile_favourites for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy profile_favourites_delete_own on public.profile_favourites for delete to authenticated
  using (user_id = (select auth.uid()));

grant select, insert, update, delete on table public.profile_favourites to authenticated, service_role;
