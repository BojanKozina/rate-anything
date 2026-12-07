CREATE TABLE "public"."follows" (
  "follower_id" uuid                     NOT NULL,
  "followee_id" uuid                     NOT NULL,
  "created_at"  timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "Follows_check" CHECK ((follower_id <> followee_id)),
  CONSTRAINT "Follows_pkey" PRIMARY KEY (follower_id, followee_id),
  CONSTRAINT "Follows_followee_id_fkey" FOREIGN KEY (followee_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT "Follows_follower_id_fkey" FOREIGN KEY (follower_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE "public"."follows"
  ENABLE ROW LEVEL SECURITY;

CREATE INDEX "Follows_followee_id_idx" ON public.follows USING btree (followee_id);

CREATE POLICY "follows_read" ON "public"."follows"
  FOR SELECT
  TO "authenticated"
  USING (((follower_id = auth.uid()) OR (followee_id = auth.uid())));

CREATE POLICY "follows_write_own" ON "public"."follows"
  FOR ALL
  TO "authenticated"
  USING ((follower_id = auth.uid()))
  WITH CHECK ((follower_id = auth.uid()));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."follows" TO "anon", "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."follows" TO "service_role";

REVOKE ALL ON TABLE "public"."follows" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."follows" TO "postgres";
