CREATE TABLE "public"."devs" (
  "user_id"  uuid                     NOT NULL,
  "added_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "devs_pkey" PRIMARY KEY (user_id),
  CONSTRAINT "devs_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

ALTER TABLE "public"."devs"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."devs" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."devs" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."devs" TO "service_role";

REVOKE ALL ON TABLE "public"."devs" FROM "anon", "authenticated";
