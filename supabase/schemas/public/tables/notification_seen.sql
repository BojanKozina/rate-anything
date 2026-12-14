create table public.notification_seen (
  user_id      uuid        not null references public.profiles (id) on delete cascade,
  -- A deterministic name for the event, built by the app: "acc:<uuid>",
  -- "rat:<uuid>:<media>", "streak:2026-12-12", so a derived feed can remember it.
  key          text        not null check (length(key) between 1 and 120),
  read_at      timestamptz,
  dismissed_at timestamptz,
  primary key (user_id, key)
);

alter table public.notification_seen enable row level security;

create policy notification_seen_own on public.notification_seen
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on table public.notification_seen to authenticated;
