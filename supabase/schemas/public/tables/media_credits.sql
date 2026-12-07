CREATE TABLE "public"."media_credits" (
  "media_id"  bigint NOT NULL,
  "person_id" bigint NOT NULL,
  CONSTRAINT "Media_Credits_media_id_fkey" FOREIGN KEY (media_id) REFERENCES public.media(id) ON DELETE CASCADE,
  CONSTRAINT "Media_Credits_person_id_fkey" FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE CASCADE
);

ALTER TABLE "public"."media_credits"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."media_credits"
  ADD COLUMN "role" public.credit_role NOT NULL;

ALTER TABLE "public"."media_credits"
  ADD COLUMN "character" text;

ALTER TABLE "public"."media_credits"
  ADD COLUMN "position" smallint NOT NULL DEFAULT 0;

ALTER TABLE "public"."media_credits"
  ADD COLUMN "created_at" timestamp WITH time zone NOT NULL DEFAULT now();

ALTER TABLE "public"."media_credits"
  ADD COLUMN "character_name" text;

ALTER TABLE "public"."media_credits"
  ADD CONSTRAINT "Media_Credits_pkey" PRIMARY KEY (media_id, person_id, ROLE);

ALTER TABLE "public"."media_credits"
  ADD CONSTRAINT "media_credits_key" UNIQUE (media_id, person_id, ROLE);

CREATE INDEX "Media_Credits_person_id_idx" ON public.media_credits USING btree (person_id);

CREATE POLICY "catalog read" ON "public"."media_credits"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "catalog write" ON "public"."media_credits"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (true);

CREATE POLICY "Media_Credits_read" ON "public"."media_credits"
  FOR SELECT
  TO "authenticated"
  USING (true);

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."media_credits" TO "anon", "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."media_credits" TO "service_role";

REVOKE ALL ON TABLE "public"."media_credits" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."media_credits" TO "postgres";
