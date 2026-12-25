CREATE TABLE "public"."profiles" (
  "id"                 uuid                     NOT NULL,
  "username"           text                     NOT NULL,
  "first_name"         text,
  "last_name"          text,
  "profile_bio"        text,
  "profile_image_url"  text,
  "public"             boolean                  NOT NULL DEFAULT true,
  "created_at"         timestamp with time zone NOT NULL DEFAULT now(),
  "home_layout"        jsonb,
  "avatar_color"       text,
  "notification_prefs" jsonb                    NOT NULL DEFAULT '{"streak": true, "ratings": true, "requests": true}'::jsonb,
  "visibility"         text                     NOT NULL DEFAULT 'public'::text,
  "friend_requests"    text                     NOT NULL DEFAULT 'everyone'::text,
  "share_activity"     boolean                  NOT NULL DEFAULT true,
  CONSTRAINT "profiles_avatar_color_check"
    CHECK (((avatar_color IS NULL) OR (avatar_color = ANY (ARRAY['coral'::text, 'lilac'::text, 'sky'::text, 'mint'::text, 'sun'::text, 'ember'::text])))),
  CONSTRAINT "profiles_bio_len" CHECK ((char_length(profile_bio) <= 160)),
  CONSTRAINT "profiles_friend_requests_check" CHECK ((friend_requests = ANY (ARRAY['everyone'::text, 'fof'::text, 'nobody'::text]))),
  CONSTRAINT "profiles_home_layout_size" CHECK (((home_layout IS NULL) OR ((jsonb_typeof(home_layout) = 'array'::text) AND (pg_column_size(home_layout) <= 20000)))),
  CONSTRAINT "profiles_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT "profiles_image_url_len" CHECK ((char_length(profile_image_url) <= 2048)),
  CONSTRAINT "profiles_name_len" CHECK (((char_length(first_name) <= 64) AND (char_length(last_name) <= 64))),
  CONSTRAINT "profiles_notification_prefs_shape"
    CHECK
    (((jsonb_typeof(notification_prefs) = 'object'::text) AND ((notification_prefs - ARRAY['requests'::text, 'ratings'::text, 'streak'::text, 'paused'::text, 'left'::text]) =
    '{}'::jsonb) AND (COALESCE(jsonb_typeof((notification_prefs -> 'requests'::text)), 'boolean'::text) = 'boolean'::text) AND
    (COALESCE(jsonb_typeof((notification_prefs -> 'ratings'::text)), 'boolean'::text) = 'boolean'::text) AND
    (COALESCE(jsonb_typeof((notification_prefs -> 'streak'::text)), 'boolean'::text) = 'boolean'::text) AND
    (COALESCE(jsonb_typeof((notification_prefs -> 'paused'::text)), 'boolean'::text) = 'boolean'::text) AND
    (COALESCE(jsonb_typeof((notification_prefs -> 'left'::text)), 'boolean'::text) = 'boolean'::text))),
  CONSTRAINT "profiles_photo_own"
    CHECK
    (((profile_image_url IS NULL) OR (profile_image_url ~ (('^https://ycptopriwchteefcharx\.supabase\.co/storage/v1/object/public/avatars/'::text || (id)::text) ||
    '/[A-Za-z0-9._-]+$'::text)))),
  CONSTRAINT "profiles_pkey" PRIMARY KEY (id),
  CONSTRAINT "profiles_username_key" UNIQUE (username),
  CONSTRAINT "profiles_username_shape" CHECK ((username ~ '^[a-z0-9](?:[a-z0-9._]{1,18}[a-z0-9])$'::text)),
  CONSTRAINT "profiles_visibility_values" CHECK ((visibility = ANY (ARRAY['public'::text, 'friends'::text, 'private'::text])))
);

ALTER TABLE "public"."profiles"
  ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX profiles_username_lower_key ON public.profiles USING btree (lower(username));

CREATE TRIGGER profiles_sync_public
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.profiles_sync_public();

CREATE TRIGGER profiles_username_free
  BEFORE INSERT OR UPDATE OF username ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.profiles_username_free();

CREATE POLICY "profiles_read" ON "public"."profiles"
  FOR SELECT
  TO "authenticated"
  USING (public.can_see_profile(id));

CREATE POLICY "profiles_update_own" ON "public"."profiles"
  FOR UPDATE
  TO "authenticated"
  USING ((id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((id = ( SELECT auth.uid() AS uid)));

REVOKE ALL ON TABLE "public"."profiles" FROM "anon";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "anon";

REVOKE ALL ON TABLE "public"."profiles" FROM "authenticated";

REVOKE ALL ("avatar_color") ON TABLE "public"."profiles" FROM "authenticated";

GRANT SELECT ("avatar_color") ON TABLE "public"."profiles" TO "authenticated";

REVOKE ALL ("created_at") ON TABLE "public"."profiles" FROM "authenticated";

GRANT SELECT ("created_at") ON TABLE "public"."profiles" TO "authenticated";

REVOKE ALL ("id") ON TABLE "public"."profiles" FROM "authenticated";

GRANT SELECT ("id") ON TABLE "public"."profiles" TO "authenticated";

REVOKE ALL ("profile_bio") ON TABLE "public"."profiles" FROM "authenticated";

GRANT SELECT ("profile_bio") ON TABLE "public"."profiles" TO "authenticated";

REVOKE ALL ("profile_image_url") ON TABLE "public"."profiles" FROM "authenticated";

GRANT SELECT ("profile_image_url") ON TABLE "public"."profiles" TO "authenticated";

REVOKE ALL ("public") ON TABLE "public"."profiles" FROM "authenticated";

GRANT SELECT ("public") ON TABLE "public"."profiles" TO "authenticated";

REVOKE ALL ("share_activity") ON TABLE "public"."profiles" FROM "authenticated";

GRANT SELECT ("share_activity") ON TABLE "public"."profiles" TO "authenticated";

REVOKE ALL ("username") ON TABLE "public"."profiles" FROM "authenticated";

GRANT SELECT ("username") ON TABLE "public"."profiles" TO "authenticated";

REVOKE ALL ("visibility") ON TABLE "public"."profiles" FROM "authenticated";

GRANT SELECT ("visibility") ON TABLE "public"."profiles" TO "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "authenticated";

REVOKE ALL ON TABLE "public"."profiles" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "service_role";
