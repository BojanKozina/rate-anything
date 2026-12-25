CREATE TABLE "public"."shelves" (
  "id"          bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "name"        text                     NOT NULL,
  "description" text,
  "private"     boolean                  NOT NULL DEFAULT false,
  "position"    integer                  NOT NULL DEFAULT 0,
  "created_at"  timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"  timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "shelves_description_len" CHECK (((description IS NULL) OR (char_length(description) <= 140))),
  CONSTRAINT "shelves_name_len" CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 40))),
  CONSTRAINT "shelves_pkey" PRIMARY KEY (id),
  "user_id"     uuid                     NOT NULL DEFAULT auth.uid(),
  CONSTRAINT "shelves_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE "public"."shelves"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON SEQUENCE "public"."shelves_id_seq" FROM "anon";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."shelves_id_seq" TO "anon";

REVOKE ALL ON SEQUENCE "public"."shelves_id_seq" FROM "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."shelves_id_seq" TO "authenticated";

REVOKE ALL ON SEQUENCE "public"."shelves_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."shelves_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."shelves_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."shelves_id_seq" TO "service_role";

CREATE INDEX shelves_user ON public.shelves USING btree (user_id, "position");

CREATE POLICY "shelves_read" ON "public"."shelves"
  FOR SELECT
  TO PUBLIC
  USING (((user_id = ( SELECT auth.uid() AS uid)) OR ((NOT private) AND public.can_see_profile(user_id))));

REVOKE ALL ON TABLE "public"."shelves" FROM "anon";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."shelves" TO "anon";

REVOKE ALL ON TABLE "public"."shelves" FROM "authenticated";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."shelves" TO "authenticated";

REVOKE ALL ON TABLE "public"."shelves" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."shelves" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."shelves" TO "service_role";
