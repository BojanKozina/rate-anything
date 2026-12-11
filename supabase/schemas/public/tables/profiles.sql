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
  USING ((id = auth.uid()))
  WITH CHECK ((id = auth.uid()));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "anon", "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "service_role";

REVOKE ALL ON TABLE "public"."profiles" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "postgres";
