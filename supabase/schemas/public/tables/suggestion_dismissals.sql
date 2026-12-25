CREATE TABLE "public"."suggestion_dismissals" (
  "target_id"  uuid                     NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "suggestion_dismissals_target_id_fkey" FOREIGN KEY (target_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
  "user_id"    uuid                     NOT NULL DEFAULT auth.uid(),
  CONSTRAINT "suggestion_dismissals_not_self" CHECK ((user_id <> target_id)),
  CONSTRAINT "suggestion_dismissals_pkey" PRIMARY KEY (user_id, target_id),
  CONSTRAINT "suggestion_dismissals_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE "public"."suggestion_dismissals"
  ENABLE ROW LEVEL SECURITY;

CREATE INDEX suggestion_dismissals_target_id_idx ON public.suggestion_dismissals USING btree (target_id);

CREATE POLICY "suggestion_dismissals_own" ON "public"."suggestion_dismissals"
  FOR ALL
  TO PUBLIC
  USING ((user_id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."suggestion_dismissals" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."suggestion_dismissals" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."suggestion_dismissals" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."suggestion_dismissals" TO "service_role";
