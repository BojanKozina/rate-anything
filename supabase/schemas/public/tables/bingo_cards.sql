CREATE TABLE "public"."bingo_cards" (
  "user_id"    uuid                     NOT NULL,
  "month"      text                     NOT NULL,
  "themes"     text[]                   NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "bingo_cards_month_check" CHECK ((month ~ '^\d{4}-\d{2}$'::text)),
  CONSTRAINT "bingo_cards_pkey" PRIMARY KEY (user_id, month),
  CONSTRAINT "bingo_cards_themes_check" CHECK ((array_length(themes, 1) = 16)),
  CONSTRAINT "bingo_cards_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE "public"."bingo_cards"
  ENABLE ROW LEVEL SECURITY;

CREATE POLICY "bingo_cards_insert_own" ON "public"."bingo_cards"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "bingo_cards_read_own" ON "public"."bingo_cards"
  FOR SELECT
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bingo_cards" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."bingo_cards" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bingo_cards" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bingo_cards" TO "service_role";
