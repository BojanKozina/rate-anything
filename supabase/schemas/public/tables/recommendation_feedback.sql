CREATE TABLE "public"."recommendation_feedback" (
  "user_id"    uuid                     NOT NULL,
  "media_id"   bigint                   NOT NULL,
  "seed_id"    bigint,
  "kind"       text                     NOT NULL DEFAULT 'dismiss'::text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "recommendation_feedback_kind_check" CHECK ((kind = ANY (ARRAY['dismiss'::text, 'less_like_this'::text]))),
  CONSTRAINT "recommendation_feedback_media_id_fkey" FOREIGN KEY (media_id) REFERENCES public.media(id) ON DELETE CASCADE,
  CONSTRAINT "recommendation_feedback_pkey" PRIMARY KEY (user_id, media_id),
  CONSTRAINT "recommendation_feedback_seed_id_fkey" FOREIGN KEY (seed_id) REFERENCES public.media(id) ON DELETE SET NULL,
  CONSTRAINT "recommendation_feedback_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE "public"."recommendation_feedback"
  ENABLE ROW LEVEL SECURITY;

CREATE INDEX recommendation_feedback_media_id_idx ON public.recommendation_feedback USING btree (media_id);

CREATE INDEX recommendation_feedback_seed_id_idx ON public.recommendation_feedback USING btree (seed_id);

CREATE POLICY "rec_feedback_own" ON "public"."recommendation_feedback"
  FOR ALL
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."recommendation_feedback" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."recommendation_feedback" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."recommendation_feedback" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."recommendation_feedback" TO "service_role";
