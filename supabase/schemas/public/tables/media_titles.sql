CREATE TABLE "public"."media_titles" (
  "media_id" bigint NOT NULL,
  CONSTRAINT "media_titles_media_id_fkey" FOREIGN KEY (media_id) REFERENCES public.media(id) ON DELETE CASCADE,
  CONSTRAINT "media_titles_pkey" PRIMARY KEY (media_id)
);

ALTER TABLE "public"."media_titles"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."media_titles"
  ADD COLUMN "media_type" public.media_type NOT NULL;

ALTER TABLE "public"."media_titles"
  ADD COLUMN "name" text NOT NULL;

ALTER TABLE "public"."media_titles"
  ADD COLUMN "series_name" text;

ALTER TABLE "public"."media_titles"
  ADD COLUMN "series_position" numeric;

ALTER TABLE "public"."media_titles"
  ADD COLUMN "series_key" text GENERATED ALWAYS AS
    (COALESCE(NULLIF(lower(TRIM(BOTH FROM series_name)), ''::text), NULLIF(lower(TRIM(BOTH FROM (regexp_match(name, '\(([^,()]+),\s*#\d+[^)]*\)$'::text))[1])), ''::text))) STORED;

ALTER TABLE "public"."media_titles"
  ADD COLUMN "clean_title" text GENERATED ALWAYS AS (regexp_replace(lower(TRIM(BOTH FROM name)), '\s*\([^)]*\)\s*$'::text, ''::text)) STORED;

ALTER TABLE "public"."media_titles"
  ADD COLUMN "root_title" text GENERATED ALWAYS AS
    (TRIM(BOTH FROM regexp_replace(regexp_replace(lower(TRIM(BOTH FROM name)), '\s*\([^)]*\)\s*$'::text, ''::text), '\s*(:.*|\s+\d+|\s+(ii|iii|iv|vi|vii|viii))$'::text, ''::text)))
    STORED;

ALTER TABLE "public"."media_titles"
  ADD COLUMN "later_part" boolean GENERATED ALWAYS AS (((COALESCE(series_position, (1)::numeric) > (1)::numeric) OR
CASE
    WHEN (media_type = 'book'::public.media_type) THEN
      ((name ~* (('(?:,\s*|\s)#\s*([2-9]|[1-9][0-9]+|0\.[0-9]+|[0-9]+\.[0-9]+|[0-9]+\s*[-'::text || chr(8211)) || '])\s*(?:;|\)|$)'::text)) OR (name ~*
      '\m(?:vol\.?|volume|book|part)\s*0*([2-9]|[1-9][0-9]+)\M'::text))
    ELSE
      ((name ~* '\m(?:part|pt\.?|vol\.?|volume|chapter)\s*0*(?:[2-9]|[1-9][0-9]+|ii|iii|iv|v|vi|vii|viii|ix|two|three|four|five)\M'::text) OR (regexp_replace(name,
      '\s*\([^)]*\)\s*$'::text, ''::text) ~* '(?:\S\s+(?:ii|iii|iv|vi|vii|viii)(?:\s*:|\s*$)|[^0-9\s]\s+[2-5](?:\s*:|\s+-\s+|\s*$))'::text))
END)) STORED;

REVOKE ALL ON TABLE "public"."media_titles" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."media_titles" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."media_titles" TO "service_role";

REVOKE ALL ON TABLE "public"."media_titles" FROM "anon", "authenticated";
