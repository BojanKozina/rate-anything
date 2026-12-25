CREATE TABLE "public"."follows" (
  "follower_id" uuid                     NOT NULL,
  "followee_id" uuid                     NOT NULL,
  "created_at"  timestamp with time zone NOT NULL DEFAULT now(),
  "accepted"    boolean                  NOT NULL DEFAULT false,
  "accepted_at" timestamp with time zone,
  CONSTRAINT "Follows_check" CHECK ((follower_id <> followee_id)),
  CONSTRAINT "Follows_pkey" PRIMARY KEY (follower_id, followee_id),
  CONSTRAINT "Follows_followee_id_fkey" FOREIGN KEY (followee_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT "Follows_follower_id_fkey" FOREIGN KEY (follower_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE "public"."follows"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."follows"
  REPLICA IDENTITY FULL;

CREATE INDEX "Follows_followee_id_idx" ON public.follows USING btree (followee_id);

CREATE UNIQUE INDEX follows_one_per_pair ON public.follows USING btree (LEAST(follower_id, followee_id), GREATEST(follower_id, followee_id));

CREATE TRIGGER follows_ids_frozen
  BEFORE UPDATE ON public.follows
  FOR EACH ROW
  EXECUTE FUNCTION public.follows_ids_frozen();

CREATE TRIGGER follows_not_blocked
  BEFORE INSERT ON public.follows
  FOR EACH ROW
  EXECUTE FUNCTION public.follows_not_blocked();

CREATE TRIGGER follows_notify_trg
  AFTER INSERT OR DELETE OR UPDATE ON public.follows
  FOR EACH ROW
  EXECUTE FUNCTION public.on_follow_notify();

CREATE TRIGGER follows_request_gate
  BEFORE INSERT ON public.follows
  FOR EACH ROW
  EXECUTE FUNCTION public.follows_request_gate();

CREATE TRIGGER follows_set_acceptance
  BEFORE INSERT ON public.follows
  FOR EACH ROW
  EXECUTE FUNCTION public.set_follow_acceptance();

CREATE TRIGGER follows_stamp_acceptance
  BEFORE UPDATE ON public.follows
  FOR EACH ROW
  EXECUTE FUNCTION public.follows_stamp_acceptance();

CREATE POLICY "follows_decide" ON "public"."follows"
  FOR UPDATE
  TO "authenticated"
  USING ((followee_id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((followee_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "follows_drop" ON "public"."follows"
  FOR DELETE
  TO "authenticated"
  USING (((follower_id = ( SELECT auth.uid() AS uid)) OR (followee_id = ( SELECT auth.uid() AS uid))));

CREATE POLICY "follows_read" ON "public"."follows"
  FOR SELECT
  TO "authenticated"
  USING (((follower_id = ( SELECT auth.uid() AS uid)) OR (followee_id = ( SELECT auth.uid() AS uid))));

CREATE POLICY "follows_request" ON "public"."follows"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((follower_id = ( SELECT auth.uid() AS uid)));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."follows" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."follows" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."follows" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."follows" TO "service_role";
