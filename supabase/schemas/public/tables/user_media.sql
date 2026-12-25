CREATE TABLE "public"."user_media" (
  "user_id"  uuid   NOT NULL,
  "media_id" bigint NOT NULL,
  CONSTRAINT "User_Media_media_id_fkey" FOREIGN KEY (media_id) REFERENCES public.media(id) ON DELETE CASCADE,
  CONSTRAINT "User_Media_pkey" PRIMARY KEY (user_id, media_id),
  CONSTRAINT "User_Media_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE "public"."user_media"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."user_media"
  REPLICA IDENTITY FULL;

ALTER TABLE "public"."user_media"
  ADD COLUMN "status" public.progress NOT NULL DEFAULT 'not_started'::public.progress;

ALTER TABLE "public"."user_media"
  ADD COLUMN "favourited" boolean NOT NULL DEFAULT false;

ALTER TABLE "public"."user_media"
  ADD COLUMN "created_at" timestamp WITH time zone NOT NULL DEFAULT now();

ALTER TABLE "public"."user_media"
  ADD COLUMN "cover_asset_id" bigint;

ALTER TABLE "public"."user_media"
  ADD COLUMN "finished_at" timestamp WITH time zone;

ALTER TABLE "public"."user_media"
  ADD COLUMN "rating" numeric(2,1);

ALTER TABLE "public"."user_media"
  ADD COLUMN "rated_at" timestamp WITH time zone;

ALTER TABLE "public"."user_media"
  ADD COLUMN "finished_precision" text;

ALTER TABLE "public"."user_media"
  ADD COLUMN "last_event_at" timestamp WITH time zone GENERATED ALWAYS AS (GREATEST(created_at, finished_at, rated_at)) STORED;

ALTER TABLE "public"."user_media"
  ADD COLUMN "rating_skipped_at" timestamp WITH time zone;

ALTER TABLE "public"."user_media"
  ADD CONSTRAINT "user_media_cover_fk" FOREIGN KEY (media_id, cover_asset_id) REFERENCES public.media_assets(media_id, id) ON DELETE SET NULL (cover_asset_id);

ALTER TABLE "public"."user_media"
  ADD CONSTRAINT "user_media_finish_needs_finished" CHECK (((finished_at IS NULL) OR (status = 'finished'::public.progress)));

ALTER TABLE "public"."user_media"
  ADD CONSTRAINT "user_media_finished_precision_check" CHECK (((finished_precision IS NULL) OR (finished_precision = ANY (ARRAY['day'::text, 'month'::text, 'year'::text]))));

ALTER TABLE "public"."user_media"
  ADD CONSTRAINT "user_media_precision_needs_date" CHECK (((finished_precision IS NULL) OR (finished_at IS NOT NULL)));

ALTER TABLE "public"."user_media"
  ADD CONSTRAINT "user_media_rated_needs_start" CHECK (((rating IS NULL) OR (status <> 'not_started'::public.progress)));

ALTER TABLE "public"."user_media"
  ADD CONSTRAINT "user_media_rating_step" CHECK (((rating >= 0.5) AND (rating <= (5)::numeric) AND ((rating * (2)::numeric) = floor((rating * (2)::numeric)))));

CREATE INDEX "User_Media_media_id_idx" ON public.user_media USING btree (media_id);

CREATE INDEX user_media_cover_idx ON public.user_media USING btree (media_id, cover_asset_id);

CREATE INDEX user_media_last_event_idx ON public.user_media USING btree (last_event_at DESC);

CREATE INDEX user_media_unrated_idx ON public.user_media USING btree (user_id, finished_at DESC)
  WHERE ((status = 'finished'::public.progress) AND (rating IS NULL) AND (rating_skipped_at IS NULL));

CREATE TRIGGER shelf_items_follow_library
  AFTER DELETE ON public.user_media
  FOR EACH ROW
  EXECUTE FUNCTION public.shelf_items_follow_library();

CREATE TRIGGER user_media_dates
  BEFORE INSERT OR UPDATE ON public.user_media
  FOR EACH ROW
  EXECUTE FUNCTION public.user_media_dates();

CREATE TRIGGER user_media_notify_trg
  AFTER INSERT OR UPDATE OF rating, rated_at ON public.user_media
  FOR EACH ROW
  EXECUTE FUNCTION public.on_user_media_notify();

CREATE POLICY "user_media_delete_own" ON "public"."user_media"
  FOR DELETE
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "user_media_insert_own" ON "public"."user_media"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "user_media_read" ON "public"."user_media"
  FOR SELECT
  TO "authenticated"
  USING (public.can_see_profile(user_id));

CREATE POLICY "user_media_update_own" ON "public"."user_media"
  FOR UPDATE
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."user_media" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."user_media" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."user_media" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."user_media" TO "service_role";
