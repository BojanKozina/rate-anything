CREATE TABLE "public"."series_books" (
  "series_id"   integer NOT NULL,
  "external_id" text    NOT NULL,
  "title"       text    NOT NULL,
  "cover"       text,
  "position"    numeric,
  CONSTRAINT "series_books_pkey" PRIMARY KEY (series_id, external_id)
);

ALTER TABLE "public"."series_books"
  ENABLE ROW LEVEL SECURITY;

CREATE POLICY "catalog insertable" ON "public"."series_books"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (true);

CREATE POLICY "series_books_read" ON "public"."series_books"
  FOR SELECT
  TO "authenticated"
  USING (true);

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."series_books" TO "anon", "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."series_books" TO "service_role";

REVOKE ALL ON TABLE "public"."series_books" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."series_books" TO "postgres";
