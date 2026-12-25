CREATE OR REPLACE FUNCTION public.profiles_sync_public()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
begin
  -- an old client that only writes `public` still lands on a valid visibility
  if tg_op = 'UPDATE' and new.visibility is not distinct from old.visibility and new."public" is distinct from old."public" then
    new.visibility := case when new."public" then 'public' else 'friends' end;
  end if;
  new."public" := new.visibility = 'public';
  return new;
end $function$;

GRANT EXECUTE ON FUNCTION "public"."profiles_sync_public"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."profiles_sync_public"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."profiles_sync_public"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."profiles_sync_public"() TO "service_role";
