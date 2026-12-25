CREATE TABLE "public"."discover_cache" (
  "source"         text                     NOT NULL,
  "theme_name"     text                     NOT NULL,
  "last_pulled_at" timestamp with time zone NOT NULL DEFAULT now(),
  "pulled_count"   integer                  NOT NULL DEFAULT 0,
  CONSTRAINT "discover_cache_pkey" PRIMARY KEY (source, theme_name)
);

ALTER TABLE "public"."discover_cache"
  ENABLE ROW LEVEL SECURITY;

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."discover_cache" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."discover_cache" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."discover_cache" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."discover_cache" TO "service_role";
