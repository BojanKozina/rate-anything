CREATE VIEW "public"."review_progress" WITH (security_invoker=off) AS  SELECT um.user_id,
    um.media_id,
    um.status
   FROM (public.user_media um
     JOIN public.reviews r ON (((r.user_id = um.user_id) AND (r.media_id = um.media_id))));

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."review_progress" TO "anon", "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."review_progress" TO "service_role";

REVOKE ALL ON TABLE "public"."review_progress" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."review_progress" TO "postgres";
