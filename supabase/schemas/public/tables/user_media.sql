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
  ADD CONSTRAINT "user_media_cover_fk" FOREIGN KEY (media_id, cover_asset_id) REFERENCES public.media_assets(media_id, id) ON DELETE SET NULL (cover_asset_id);

ALTER TABLE "public"."user_media"
  ADD CONSTRAINT "user_media_finished_precision_check" CHECK (((finished_precision IS NULL) OR (finished_precision = ANY (ARRAY['day'::text, 'month'::text, 'year'::text]))));

ALTER TABLE "public"."user_media"
  ADD CONSTRAINT "user_media_rating_step" CHECK (((rating >= (0)::numeric) AND (rating <= (5)::numeric) AND ((rating * (2)::numeric) = floor((rating * (2)::numeric)))));

-- The newest thing that happened to this row. The friends feed sorts by it, so it has
-- to cut by it too: ordering on created_at and re-sorting afterwards hid anything
-- finished or rated long after it was shelved. Generated, so nothing can fall behind.
ALTER TABLE "public"."user_media"
  ADD COLUMN "last_event_at" timestamp WITH time zone
  GENERATED ALWAYS AS (GREATEST(created_at, finished_at, rated_at)) STORED;

CREATE INDEX "User_Media_media_id_idx" ON public.user_media USING btree (media_id);

CREATE INDEX "user_media_last_event_idx" ON public.user_media USING btree (last_event_at DESC);

CREATE POLICY "user_media_read" ON "public"."user_media"
  FOR SELECT
  TO "authenticated"
  USING (public.can_see_profile(user_id));

create policy user_media_insert_own on public.user_media for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy user_media_update_own on public.user_media for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy user_media_delete_own on public.user_media for delete to authenticated
  using (user_id = (select auth.uid()));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."user_media" TO "anon", "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."user_media" TO "service_role";

REVOKE ALL ON TABLE "public"."user_media" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."user_media" TO "postgres";

-- Skip means "stop offering me this", so it survives a reload. Undo clears it.
alter table public.user_media add column rating_skipped_at timestamptz;

create index user_media_unrated_idx
  on public.user_media (user_id, finished_at desc)
  where status = 'finished' and rating is null and rating_skipped_at is null;

create index user_media_cover_idx on public.user_media (media_id, cover_asset_id);
