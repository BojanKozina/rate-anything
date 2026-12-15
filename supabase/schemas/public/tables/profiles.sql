CREATE TABLE "public"."profiles" (
  "id"                uuid                     NOT NULL,
  "username"          text                     NOT NULL,
  "first_name"        text,
  "last_name"         text,
  "profile_bio"       text,
  "profile_image_url" text,
  -- Public unless the owner says otherwise, Instagram-style. A private profile is
  -- readable only by followers its owner has accepted; see can_see_profile.
  "public"            boolean                  NOT NULL DEFAULT true,
  "created_at"        timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "profiles_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT "profiles_pkey" PRIMARY KEY (id),
  CONSTRAINT "profiles_username_key" UNIQUE (username)
);

ALTER TABLE "public"."profiles"
  ENABLE ROW LEVEL SECURITY;

-- The home widget arrangement: [{kind, x, y, w, h, media}, ...]. NULL means the user
-- has never rearranged it and should get the default. Validated on read in the client,
-- which throws the whole value away rather than render half an arrangement.
ALTER TABLE "public"."profiles"
  ADD COLUMN IF NOT EXISTS "home_layout" jsonb;

-- The editor caps these, but the editor is not the boundary: anyone signed in can
-- post straight to the API. 64 for the username because handle_new_user falls back to
-- the raw user id, and a uuid is 36 characters.
ALTER TABLE "public"."profiles"
  ADD CONSTRAINT "profiles_username_len" CHECK ((char_length(username) BETWEEN 1 AND 64));

ALTER TABLE "public"."profiles"
  ADD CONSTRAINT "profiles_bio_len" CHECK ((char_length(profile_bio) <= 500));

ALTER TABLE "public"."profiles"
  ADD CONSTRAINT "profiles_name_len" CHECK (((char_length(first_name) <= 64) AND (char_length(last_name) <= 64)));

ALTER TABLE "public"."profiles"
  ADD CONSTRAINT "profiles_image_url_len" CHECK ((char_length(profile_image_url) <= 2048));

CREATE POLICY "profiles_read" ON "public"."profiles"
  FOR SELECT
  TO "authenticated"
  USING (public.can_see_profile(id));

CREATE POLICY "profiles_update_own" ON "public"."profiles"
  FOR UPDATE
  TO "authenticated"
  USING ((id = (select auth.uid())))
  WITH CHECK ((id = (select auth.uid())));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "anon", "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "service_role";

REVOKE ALL ON TABLE "public"."profiles" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "postgres";

-- Null means "derive one from the username".
alter table public.profiles add column avatar_color text,
  add constraint profiles_avatar_color_check
    check (avatar_color is null or avatar_color in ('coral','lilac','sky','mint','sun','ember'));

alter table public.profiles add column notification_prefs jsonb not null
  default '{"requests": true, "ratings": true, "streak": true}'::jsonb;

create unique index profiles_username_lower_key on public.profiles (lower(username));

alter table public.profiles add constraint profiles_username_shape
  check (username ~ '^[a-z0-9](?:[a-z0-9._]{1,18}[a-z0-9])$') not valid;

-- Others get the public columns; your own private ones come from my_settings().
revoke select on public.profiles from anon, authenticated;
grant select (id, username, profile_bio, profile_image_url, public, created_at, avatar_color, visibility)
  on public.profiles to authenticated;

-- Settings → Privacy & safety. Who may send requests is enforced by follows_request_gate.
alter table public.profiles
  add column friend_requests text not null default 'everyone',
  add column share_activity boolean not null default true,
  add constraint profiles_friend_requests_check check (friend_requests in ('everyone', 'fof', 'nobody'));
grant select (share_activity) on public.profiles to authenticated;

-- The prefs object holds booleans for these keys only.
alter table public.profiles add constraint profiles_notification_prefs_shape check (
  jsonb_typeof(notification_prefs) = 'object'
  and notification_prefs - array['requests', 'ratings', 'streak', 'paused'] = '{}'::jsonb
  and coalesce(jsonb_typeof(notification_prefs -> 'requests'), 'boolean') = 'boolean'
  and coalesce(jsonb_typeof(notification_prefs -> 'ratings'), 'boolean') = 'boolean'
  and coalesce(jsonb_typeof(notification_prefs -> 'streak'), 'boolean') = 'boolean'
  and coalesce(jsonb_typeof(notification_prefs -> 'paused'), 'boolean') = 'boolean'
);
