CREATE TABLE "public"."suspensions" (
  "user_id" uuid                     NOT NULL,
  "reason"  text                     NOT NULL,
  "at"      timestamp with time zone NOT NULL DEFAULT now(),
  "by"      uuid,
  "note"    text,
  CONSTRAINT "suspensions_by_fkey" FOREIGN KEY (BY) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT "suspensions_note_check" CHECK ((char_length(note) <= 500)),
  CONSTRAINT "suspensions_pkey" PRIMARY KEY (user_id),
  CONSTRAINT "suspensions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

ALTER TABLE "public"."suspensions"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."suspensions" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."suspensions" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."suspensions" TO "service_role";

REVOKE ALL ON TABLE "public"."suspensions" FROM "anon", "authenticated";
