CREATE TABLE "public"."media_themes" (
  "media_id"   bigint                   NOT NULL,
  "theme_id"   bigint                   NOT NULL,
  "accuracy"   real                     NOT NULL DEFAULT 1.0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "Media_Themes_accuracy_check" CHECK (((accuracy >= (0)::double precision) AND (accuracy <= (1)::double precision))),
  CONSTRAINT "Media_Themes_media_id_fkey" FOREIGN KEY (media_id) REFERENCES public.media(id) ON DELETE CASCADE,
  CONSTRAINT "Media_Themes_pkey" PRIMARY KEY (media_id, theme_id),
  CONSTRAINT "Media_Themes_theme_id_fkey" FOREIGN KEY (theme_id) REFERENCES public.themes(id) ON DELETE CASCADE
);

ALTER TABLE "public"."media_themes"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."media_themes"
  SET (autovacuum_vacuum_scale_factor=0.02);

CREATE INDEX media_themes_high_acc_idx ON public.media_themes USING btree (theme_id, accuracy DESC, media_id)
  WHERE (accuracy >= (0.35)::double precision);

CREATE INDEX media_themes_media_acc_idx ON public.media_themes USING btree (media_id, accuracy DESC);

CREATE INDEX media_themes_theme_media_idx ON public.media_themes USING btree (theme_id, media_id) INCLUDE (accuracy);

CREATE POLICY "Media_Themes_read" ON "public"."media_themes"
  FOR SELECT
  TO "authenticated"
  USING (true);

REVOKE ALL ON TABLE "public"."media_themes" FROM "anon";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER ON TABLE "public"."media_themes" TO "anon";

REVOKE ALL ON TABLE "public"."media_themes" FROM "authenticated";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER ON TABLE "public"."media_themes" TO "authenticated";

REVOKE ALL ON TABLE "public"."media_themes" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."media_themes" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."media_themes" TO "service_role";
