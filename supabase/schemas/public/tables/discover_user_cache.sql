CREATE TABLE "public"."discover_user_cache" (
  "user_id"       uuid                     NOT NULL,
  "media_filter"  text                     NOT NULL,
  "want_seeds"    integer                  NOT NULL,
  "per_seed"      integer                  NOT NULL,
  "cache_version" integer                  NOT NULL DEFAULT 7,
  "shelf_sig"     text                     NOT NULL,
  "rows_json"     jsonb                    NOT NULL,
  "cached_at"     timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "discover_user_cache_pkey" PRIMARY KEY (user_id, media_filter, want_seeds, per_seed),
  CONSTRAINT "discover_user_cache_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE "public"."discover_user_cache"
  ENABLE ROW LEVEL SECURITY;

CREATE POLICY "discover_user_cache_own" ON "public"."discover_user_cache"
  FOR ALL
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."discover_user_cache" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."discover_user_cache" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."discover_user_cache" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."discover_user_cache" TO "service_role";
