CREATE TABLE "public"."left_titles" (
  "id"         bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "from_id"    uuid                     NOT NULL,
  "to_id"      uuid                     NOT NULL,
  "media_id"   bigint                   NOT NULL,
  "note"       text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "answer"     text,
  CONSTRAINT "left_titles_answer" CHECK ((answer = ANY (ARRAY['kept'::text, 'known'::text, 'no'::text]))),
  CONSTRAINT "left_titles_not_self" CHECK ((from_id <> to_id)),
  CONSTRAINT "left_titles_note_len" CHECK (((char_length(note) >= 1) AND (char_length(note) <= 100))),
  CONSTRAINT "left_titles_once" UNIQUE (from_id, to_id, media_id),
  CONSTRAINT "left_titles_pkey" PRIMARY KEY (id),
  CONSTRAINT "left_titles_media_id_fkey" FOREIGN KEY (media_id) REFERENCES public.media(id) ON DELETE CASCADE,
  CONSTRAINT "left_titles_from_id_fkey" FOREIGN KEY (from_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT "left_titles_to_id_fkey" FOREIGN KEY (to_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

ALTER TABLE "public"."left_titles"
  ENABLE ROW LEVEL SECURITY;

CREATE INDEX left_titles_media_idx ON public.left_titles USING btree (media_id);

CREATE INDEX left_titles_to_idx ON public.left_titles USING btree (to_id);

REVOKE ALL ON SEQUENCE "public"."left_titles_id_seq" FROM "anon";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."left_titles_id_seq" TO "anon";

REVOKE ALL ON SEQUENCE "public"."left_titles_id_seq" FROM "authenticated";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."left_titles_id_seq" TO "authenticated";

REVOKE ALL ON SEQUENCE "public"."left_titles_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."left_titles_id_seq" TO "postgres";

REVOKE ALL ON SEQUENCE "public"."left_titles_id_seq" FROM "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."left_titles_id_seq" TO "service_role";

REVOKE ALL ON TABLE "public"."left_titles" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."left_titles" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."left_titles" TO "service_role";

REVOKE ALL ON TABLE "public"."left_titles" FROM "anon", "authenticated";
