CREATE TABLE "public"."notification_seen" (
  "user_id"      uuid                     NOT NULL,
  "key"          text                     NOT NULL,
  "read_at"      timestamp with time zone,
  "dismissed_at" timestamp with time zone,
  CONSTRAINT "notification_seen_key_check" CHECK (((length(key) >= 1) AND (length(key) <= 120))),
  CONSTRAINT "notification_seen_pkey" PRIMARY KEY (user_id, key),
  CONSTRAINT "notification_seen_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE "public"."notification_seen"
  ENABLE ROW LEVEL SECURITY;

CREATE POLICY "notification_seen_own" ON "public"."notification_seen"
  FOR ALL
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."notification_seen" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."notification_seen" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."notification_seen" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."notification_seen" TO "service_role";
