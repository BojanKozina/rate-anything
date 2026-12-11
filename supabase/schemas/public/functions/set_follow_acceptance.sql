-- Who may let a follower in is the followee, so acceptance can never be a value the
-- client sends: a follower who could write it could read any private profile they
-- liked. A public profile accepts on the spot, a private one gets a request.
CREATE OR REPLACE FUNCTION public.set_follow_acceptance ()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$begin
  new.accepted := coalesce(
    (select p."public" from public."profiles" p where p.id = new.followee_id),
    false
  );
  return new;
end;$function$;

GRANT EXECUTE ON FUNCTION "public"."set_follow_acceptance"() TO PUBLIC, "anon", "authenticated";

GRANT EXECUTE ON FUNCTION "public"."set_follow_acceptance"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."set_follow_acceptance"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_follow_acceptance"() TO "postgres";
