CREATE TABLE "public"."series_books" (
  "series_id"    integer NOT NULL,
  "external_id"  text    NOT NULL,
  "title"        text    NOT NULL,
  "cover"        text,
  "position"     numeric,
  "release_date" date,
  CONSTRAINT "series_books_pkey" PRIMARY KEY (series_id, external_id)
);

ALTER TABLE "public"."series_books"
  ENABLE ROW LEVEL SECURITY;

CREATE POLICY "series_books_read" ON "public"."series_books"
  FOR SELECT
  TO "authenticated"
  USING (true);

REVOKE ALL ON TABLE "public"."series_books" FROM "anon";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER ON TABLE "public"."series_books" TO "anon";

REVOKE ALL ON TABLE "public"."series_books" FROM "authenticated";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER ON TABLE "public"."series_books" TO "authenticated";

REVOKE ALL ON TABLE "public"."series_books" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."series_books" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."series_books" TO "service_role";
