CREATE TABLE "public"."series_put_away" (
  "series_id"  integer                  NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "user_id"    uuid                     NOT NULL DEFAULT auth.uid(),
  CONSTRAINT "series_put_away_pkey" PRIMARY KEY (user_id, series_id),
  CONSTRAINT "series_put_away_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

ALTER TABLE "public"."series_put_away"
  ENABLE ROW LEVEL SECURITY;

CREATE POLICY "series_put_away_own" ON "public"."series_put_away"
  FOR ALL
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

REVOKE ALL ON TABLE "public"."series_put_away" FROM "authenticated";

GRANT DELETE, INSERT, SELECT ON TABLE "public"."series_put_away" TO "authenticated";

REVOKE ALL ON TABLE "public"."series_put_away" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."series_put_away" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."series_put_away" TO "service_role";

REVOKE ALL ON TABLE "public"."series_put_away" FROM "anon";
