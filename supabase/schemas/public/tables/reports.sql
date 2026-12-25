CREATE TABLE "public"."reports" (
  "id"               bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "target_user_id"   uuid                     NOT NULL,
  "target_review_id" bigint,
  "reason"           text                     NOT NULL,
  "note"             text,
  "created_at"       timestamp with time zone NOT NULL DEFAULT now(),
  "status"           text                     NOT NULL DEFAULT 'open'::text,
  CONSTRAINT "reports_note_len" CHECK ((char_length(note) <= 300)),
  CONSTRAINT "reports_note_needed" CHECK (((reason <> 'other'::text) OR (char_length(btrim(COALESCE(note, ''::text))) > 0))),
  CONSTRAINT "reports_pkey" PRIMARY KEY (id),
  CONSTRAINT "reports_profile_is_person" CHECK (((reason <> 'profile'::text) OR (target_review_id IS NULL))),
  CONSTRAINT "reports_reason" CHECK ((reason = ANY (ARRAY['spam'::text, 'harass'::text, 'profile'::text, 'spoiler'::text, 'other'::text]))),
  CONSTRAINT "reports_spoiler_is_review" CHECK (((reason <> 'spoiler'::text) OR (target_review_id IS NOT NULL))),
  CONSTRAINT "reports_status" CHECK ((status = ANY (ARRAY['open'::text, 'reviewed'::text, 'dismissed'::text]))),
  CONSTRAINT "reports_target_user_id_fkey" FOREIGN KEY (target_user_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT "reports_target_review_id_fkey" FOREIGN KEY (target_review_id) REFERENCES public.reviews(id) ON DELETE SET NULL,
  "reporter_id"      uuid                     NOT NULL DEFAULT auth.uid(),
  CONSTRAINT "reports_not_self" CHECK ((reporter_id <> target_user_id)),
  CONSTRAINT "reports_reporter_id_fkey" FOREIGN KEY (reporter_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE "public"."reports"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."reports" FROM "authenticated";

CREATE INDEX reports_target_review_id_idx ON public.reports USING btree (target_review_id);

CREATE INDEX reports_target_user_id_idx ON public.reports USING btree (target_user_id);

CREATE TRIGGER reports_guard
  BEFORE INSERT ON public.reports
  FOR EACH ROW
  EXECUTE FUNCTION public.reports_guard();

REVOKE ALL ON SEQUENCE "public"."reports_id_seq" FROM "anon";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."reports_id_seq" TO "anon";

REVOKE ALL ON SEQUENCE "public"."reports_id_seq" FROM "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."reports_id_seq" TO "authenticated";

REVOKE ALL ON SEQUENCE "public"."reports_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."reports_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."reports_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."reports_id_seq" TO "service_role";

CREATE UNIQUE INDEX reports_once ON public.reports USING btree (reporter_id, target_user_id, COALESCE(target_review_id, (0)::bigint))
  WHERE (status = 'open'::text);

CREATE POLICY "reports_file_own" ON "public"."reports"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (((reporter_id = ( SELECT auth.uid() AS uid)) AND (status = 'open'::text)));

REVOKE ALL ("note") ON TABLE "public"."reports" FROM "authenticated";

GRANT INSERT ("note") ON TABLE "public"."reports" TO "authenticated";

REVOKE ALL ("reason") ON TABLE "public"."reports" FROM "authenticated";

GRANT INSERT ("reason") ON TABLE "public"."reports" TO "authenticated";

REVOKE ALL ("target_review_id") ON TABLE "public"."reports" FROM "authenticated";

GRANT INSERT ("target_review_id") ON TABLE "public"."reports" TO "authenticated";

REVOKE ALL ("target_user_id") ON TABLE "public"."reports" FROM "authenticated";

GRANT INSERT ("target_user_id") ON TABLE "public"."reports" TO "authenticated";

REVOKE ALL ON TABLE "public"."reports" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."reports" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."reports" TO "service_role";

REVOKE ALL ON TABLE "public"."reports" FROM "anon";
