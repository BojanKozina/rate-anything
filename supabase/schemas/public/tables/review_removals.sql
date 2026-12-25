CREATE TABLE "public"."review_removals" (
  "review_id" bigint                   NOT NULL,
  "reason"    text                     NOT NULL,
  "at"        timestamp with time zone NOT NULL DEFAULT now(),
  "by"        uuid,
  "note"      text,
  "lifted_at" timestamp with time zone,
  "times"     integer                  NOT NULL DEFAULT 1,
  CONSTRAINT "review_removals_by_fkey" FOREIGN KEY (BY) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT "review_removals_note_check" CHECK ((char_length(note) <= 500)),
  CONSTRAINT "review_removals_pkey" PRIMARY KEY (review_id),
  CONSTRAINT "review_removals_review_id_fkey" FOREIGN KEY (review_id) REFERENCES public.reviews(id) ON DELETE CASCADE
);

ALTER TABLE "public"."review_removals"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."review_removals" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."review_removals" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."review_removals" TO "service_role";

REVOKE ALL ON TABLE "public"."review_removals" FROM "anon", "authenticated";
