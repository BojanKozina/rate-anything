CREATE TABLE "public"."blocks" (
  "user_id"    uuid                     NOT NULL,
  "target_id"  uuid                     NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "prior"      jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT "blocks_not_self" CHECK ((user_id <> target_id)),
  CONSTRAINT "blocks_pkey" PRIMARY KEY (user_id, target_id),
  CONSTRAINT "blocks_target_id_fkey" FOREIGN KEY (target_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT "blocks_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE "public"."blocks"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."blocks" FROM "authenticated";

CREATE INDEX blocks_target_idx ON public.blocks USING btree (target_id);

CREATE POLICY "blocks_read_own" ON "public"."blocks"
  FOR SELECT
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)));

REVOKE ALL ("created_at") ON TABLE "public"."blocks" FROM "authenticated";

GRANT SELECT ("created_at") ON TABLE "public"."blocks" TO "authenticated";

REVOKE ALL ("target_id") ON TABLE "public"."blocks" FROM "authenticated";

GRANT SELECT ("target_id") ON TABLE "public"."blocks" TO "authenticated";

REVOKE ALL ("user_id") ON TABLE "public"."blocks" FROM "authenticated";

GRANT SELECT ("user_id") ON TABLE "public"."blocks" TO "authenticated";

REVOKE ALL ON TABLE "public"."blocks" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."blocks" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."blocks" TO "service_role";

REVOKE ALL ON TABLE "public"."blocks" FROM "anon";
