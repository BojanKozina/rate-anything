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

-- Whether the followee has let this person in. Set by the trigger below, never by the
-- client: a follower who could write it could read any private profile they liked.
ALTER TABLE "public"."follows"
  ADD COLUMN "accepted" boolean NOT NULL DEFAULT false;

CREATE TRIGGER "follows_set_acceptance"
  BEFORE INSERT ON public.follows
  FOR EACH ROW EXECUTE FUNCTION public.set_follow_acceptance();

-- follows_decide lets the followee write this row, which is how a request is accepted.
-- It cannot say "only the accepted column", so without this the followee could point
-- the row at anyone and manufacture a follower who never asked.
CREATE TRIGGER "follows_freeze_ids"
  BEFORE UPDATE ON public.follows
  FOR EACH ROW EXECUTE FUNCTION public.follows_ids_frozen();

CREATE INDEX "Follows_followee_id_idx" ON public.follows USING btree (followee_id);

CREATE POLICY "follows_read" ON "public"."follows"
  FOR SELECT
  TO "authenticated"
  USING (((follower_id = auth.uid()) OR (followee_id = auth.uid())));

-- One policy per command: asking, deciding and ending are three different rights, and
-- two of them belong to the followee rather than the follower. FOR ALL cannot say that.

-- Anyone may ask, as themselves. The trigger decides whether it lands accepted.
CREATE POLICY "follows_request" ON "public"."follows"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((follower_id = auth.uid()));

-- Only the person being followed accepts, rejects, or demotes a follower. Which row
-- they may touch is this policy's job; which columns is follows_freeze_ids's.
CREATE POLICY "follows_decide" ON "public"."follows"
  FOR UPDATE
  TO "authenticated"
  USING ((followee_id = auth.uid()))
  WITH CHECK ((followee_id = auth.uid()));

-- Either side can end it: the follower unfollows, the followee removes them.
CREATE POLICY "follows_drop" ON "public"."follows"
  FOR DELETE
  TO "authenticated"
  USING (((follower_id = auth.uid()) OR (followee_id = auth.uid())));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."follows" TO "anon", "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."follows" TO "service_role";

REVOKE ALL ON TABLE "public"."follows" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."follows" TO "postgres";
