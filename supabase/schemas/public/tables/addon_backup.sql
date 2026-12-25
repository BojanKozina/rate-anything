CREATE TABLE "public"."addon_backup" (
  "addon"   text                     NOT NULL,
  "item"    text                     NOT NULL,
  "rating"  smallint,
  "status"  smallint,
  "day"     date,
  "fav"     boolean                  NOT NULL DEFAULT false,
  "at"      timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "addon_backup_addon_check" CHECK ((addon ~ '^([a-z0-9][a-z0-9-]{0,38}\.)?[a-z0-9][a-z0-9-]{1,29}$'::text)),
  CONSTRAINT "addon_backup_day_check" CHECK (((day >= '1900-01-01'::date) AND (day <= '2199-12-31'::date))),
  CONSTRAINT "addon_backup_item_check" CHECK (((item ~ '^[A-Za-z0-9][A-Za-z0-9._:~-]{0,99}$'::text) AND (item !~ '^own:'::text))),
  CONSTRAINT "addon_backup_rating_check" CHECK (((rating >= 1) AND (rating <= 10))),
  CONSTRAINT "addon_backup_status_check" CHECK (((status >= 0) AND (status <= 4))),
  "user_id" uuid                     NOT NULL DEFAULT auth.uid(),
  CONSTRAINT "addon_backup_pkey" PRIMARY KEY (user_id, addon, item),
  CONSTRAINT "addon_backup_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

ALTER TABLE "public"."addon_backup"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."addon_backup"
  FORCE ROW LEVEL SECURITY;

CREATE TRIGGER addon_backup_limit
  AFTER INSERT ON public.addon_backup REFERENCING NEW TABLE AS added
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.addon_backup_limit();

CREATE POLICY "only the owner" ON "public"."addon_backup"
  FOR ALL
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

REVOKE ALL ON TABLE "public"."addon_backup" FROM "authenticated";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "public"."addon_backup" TO "authenticated";

REVOKE ALL ON TABLE "public"."addon_backup" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."addon_backup" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."addon_backup" TO "service_role";

REVOKE ALL ON TABLE "public"."addon_backup" FROM "anon";
