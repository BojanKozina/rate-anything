CREATE OR REPLACE FUNCTION public.set_follow_acceptance()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if current_setting('app.restoring_follow', true) = '1' then
    return new;
  end if;
  new.accepted := false;
  new.created_at := now();
  return new;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."set_follow_acceptance"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."set_follow_acceptance"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_follow_acceptance"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_follow_acceptance"() TO "service_role";
