CREATE OR REPLACE FUNCTION public.follows_stamp_acceptance()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  begin
    -- Set here rather than trusted from the client: follows_decide lets the followee
    -- write this row, and a date they chose could put the event anywhere in the feed.
    if new.accepted and not old.accepted then
      new.accepted_at := now();
    elsif not new.accepted then
      new.accepted_at := null;
    else
      new.accepted_at := old.accepted_at;
    end if;
    return new;
  end;
  $function$;

REVOKE ALL ON FUNCTION "public"."follows_stamp_acceptance"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."follows_stamp_acceptance"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."follows_stamp_acceptance"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."follows_stamp_acceptance"() TO "service_role";
