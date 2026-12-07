CREATE TABLE "public"."media_categories" (
  "media_id"    bigint                   NOT NULL,
  "category_id" bigint                   NOT NULL,
  "created_at"  timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "Media_Categories_category_id_fkey" FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE CASCADE,
  CONSTRAINT "Media_Categories_media_id_fkey" FOREIGN KEY (media_id) REFERENCES public.media(id) ON DELETE CASCADE,
  CONSTRAINT "Media_Categories_pkey" PRIMARY KEY (media_id, category_id)
);

ALTER TABLE "public"."media_categories"
  ENABLE ROW LEVEL SECURITY;

CREATE INDEX "Media_Categories_category_id_idx" ON public.media_categories USING btree (category_id);

CREATE POLICY "catalog read" ON "public"."media_categories"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "catalog write" ON "public"."media_categories"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (true);

CREATE POLICY "Media_Categories_read" ON "public"."media_categories"
  FOR SELECT
  TO "authenticated"
  USING (true);

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."media_categories" TO "anon", "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."media_categories" TO "service_role";

REVOKE ALL ON TABLE "public"."media_categories" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."media_categories" TO "postgres";
