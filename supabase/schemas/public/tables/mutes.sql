CREATE TABLE "public"."mutes" (
  "user_id"    uuid                     NOT NULL,
  "target_id"  uuid                     NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "mutes_not_self" CHECK ((user_id <> target_id)),
  CONSTRAINT "mutes_pkey" PRIMARY KEY (user_id, target_id),
  CONSTRAINT "mutes_target_id_fkey" FOREIGN KEY (target_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT "mutes_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE "public"."mutes"
  ENABLE ROW LEVEL SECURITY;

CREATE INDEX mutes_target_idx ON public.mutes USING btree (target_id);

CREATE POLICY "mutes_add_own" ON "public"."mutes"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "mutes_drop_own" ON "public"."mutes"
  FOR DELETE
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "mutes_read_own" ON "public"."mutes"
  FOR SELECT
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."mutes" TO "authenticated";

REVOKE ALL ON TABLE "public"."mutes" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."mutes" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."mutes" TO "service_role";

REVOKE ALL ON TABLE "public"."mutes" FROM "anon";
