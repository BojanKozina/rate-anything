CREATE TABLE "public"."app_settings" (
  "id"              boolean                  NOT NULL DEFAULT true,
  "maintenance"     boolean                  NOT NULL DEFAULT false,
  "maintenance_msg" text                     NOT NULL DEFAULT 'We’re doing some quick work on the shelves. Back soon.'::text,
  "min_version"     text                     NOT NULL DEFAULT '0.0.0'::text,
  "banner_on"       boolean                  NOT NULL DEFAULT false,
  "banner_tone"     text                     NOT NULL DEFAULT 'info'::text,
  "banner_text"     text                     NOT NULL DEFAULT ''::text,
  "updated_at"      timestamp with time zone NOT NULL DEFAULT now(),
  "updated_by"      uuid,
  "banner_at"       timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "app_settings_banner_text_check" CHECK ((char_length(banner_text) <= 200)),
  CONSTRAINT "app_settings_banner_tone_check" CHECK ((banner_tone = ANY (ARRAY['info'::text, 'warning'::text, 'release'::text]))),
  CONSTRAINT "app_settings_id_check" CHECK (id),
  CONSTRAINT "app_settings_min_version_check" CHECK ((min_version ~ '^\d+\.\d+\.\d+$'::text)),
  CONSTRAINT "app_settings_pkey" PRIMARY KEY (id),
  CONSTRAINT "app_settings_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE "public"."app_settings"
  ENABLE ROW LEVEL SECURITY;

CREATE POLICY "app_settings_read" ON "public"."app_settings"
  FOR SELECT
  TO "anon", "authenticated"
  USING (true);

REVOKE ALL ON TABLE "public"."app_settings" FROM "anon";

GRANT SELECT ON TABLE "public"."app_settings" TO "anon";

REVOKE ALL ON TABLE "public"."app_settings" FROM "authenticated";

GRANT SELECT ON TABLE "public"."app_settings" TO "authenticated";

REVOKE ALL ON TABLE "public"."app_settings" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."app_settings" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."app_settings" TO "service_role";
