CREATE TABLE "public"."profile_favourites" (
  "user_id" uuid NOT NULL,
  CONSTRAINT "profile_favourites_user_fkey" FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE "public"."profile_favourites"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."profile_favourites"
  ADD COLUMN "kind" public.media_type NOT NULL;

ALTER TABLE "public"."profile_favourites"
  ADD COLUMN "slot" smallint NOT NULL;

ALTER TABLE "public"."profile_favourites"
  ADD COLUMN "media_id" bigint NOT NULL;

ALTER TABLE "public"."profile_favourites"
  ADD COLUMN "created_at" timestamp WITH time zone NOT NULL DEFAULT now();

ALTER TABLE "public"."profile_favourites"
  ADD CONSTRAINT "profile_favourites_once" UNIQUE (user_id, kind, media_id);

ALTER TABLE "public"."profile_favourites"
  ADD CONSTRAINT "profile_favourites_one_slot" UNIQUE (user_id, slot);

ALTER TABLE "public"."profile_favourites"
  ADD CONSTRAINT "profile_favourites_pkey" PRIMARY KEY (user_id, kind, slot);

ALTER TABLE "public"."profile_favourites"
  ADD CONSTRAINT "profile_favourites_slot_check" CHECK (((slot >= 0) AND (slot <= 3)));

ALTER TABLE "public"."profile_favourites"
  ADD CONSTRAINT "profile_favourites_media_fkey" FOREIGN KEY (media_id, kind) REFERENCES public.media(id, media_type) ON DELETE CASCADE;

CREATE INDEX profile_favourites_media_idx ON public.profile_favourites USING btree (media_id, kind);

CREATE TRIGGER profile_favourites_notify_trg
  AFTER INSERT ON public.profile_favourites
  FOR EACH ROW
  EXECUTE FUNCTION public.on_favourite_notify();

CREATE POLICY "profile_favourites_delete_own" ON "public"."profile_favourites"
  FOR DELETE
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "profile_favourites_insert_own" ON "public"."profile_favourites"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "profile_favourites_read" ON "public"."profile_favourites"
  FOR SELECT
  TO "authenticated"
  USING (public.can_see_profile(user_id));

CREATE POLICY "profile_favourites_update_own" ON "public"."profile_favourites"
  FOR UPDATE
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profile_favourites" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."profile_favourites" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profile_favourites" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profile_favourites" TO "service_role";
