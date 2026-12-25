CREATE TABLE "public"."dev_log" (
  "id"            bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "dev_id"        uuid,
  "action"        text                     NOT NULL,
  "target_user"   uuid,
  "target_review" bigint,
  "detail"        jsonb,
  "at"            timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "dev_log_dev_id_fkey" FOREIGN KEY (dev_id) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT "dev_log_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."dev_log"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON SEQUENCE "public"."dev_log_id_seq" FROM "anon";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."dev_log_id_seq" TO "anon";

REVOKE ALL ON SEQUENCE "public"."dev_log_id_seq" FROM "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."dev_log_id_seq" TO "authenticated";

REVOKE ALL ON SEQUENCE "public"."dev_log_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."dev_log_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."dev_log_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."dev_log_id_seq" TO "service_role";

REVOKE ALL ON TABLE "public"."dev_log" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."dev_log" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."dev_log" TO "service_role";

REVOKE ALL ON TABLE "public"."dev_log" FROM "anon", "authenticated";
