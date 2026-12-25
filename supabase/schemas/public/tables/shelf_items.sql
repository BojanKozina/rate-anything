CREATE TABLE "public"."shelf_items" (
  "shelf_id" bigint                   NOT NULL,
  "media_id" bigint                   NOT NULL,
  "position" integer                  NOT NULL,
  "added_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "shelf_items_media_id_fkey" FOREIGN KEY (media_id) REFERENCES public.media(id) ON DELETE CASCADE,
  CONSTRAINT "shelf_items_pkey" PRIMARY KEY (shelf_id, media_id),
  CONSTRAINT "shelf_items_position" CHECK (("position" >= 0)),
  CONSTRAINT "shelf_items_shelf_id_fkey" FOREIGN KEY (shelf_id) REFERENCES public.shelves(id) ON DELETE CASCADE
);

ALTER TABLE "public"."shelf_items"
  ENABLE ROW LEVEL SECURITY;

CREATE INDEX shelf_items_media_id_idx ON public.shelf_items USING btree (media_id);

CREATE POLICY "shelf_items_read" ON "public"."shelf_items"
  FOR SELECT
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.shelves s
  WHERE (s.id = shelf_items.shelf_id))));

REVOKE ALL ON TABLE "public"."shelf_items" FROM "anon";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."shelf_items" TO "anon";

REVOKE ALL ON TABLE "public"."shelf_items" FROM "authenticated";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."shelf_items" TO "authenticated";

REVOKE ALL ON TABLE "public"."shelf_items" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."shelf_items" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."shelf_items" TO "service_role";
