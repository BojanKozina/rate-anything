CREATE VIEW "public"."profile_names" WITH (security_invoker=true) AS  SELECT id,
    username,
    profile_image_url
   FROM public.profiles;

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profile_names" TO "authenticated";

REVOKE ALL ON TABLE "public"."profile_names" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profile_names" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profile_names" TO "service_role";

REVOKE ALL ON TABLE "public"."profile_names" FROM "anon";
