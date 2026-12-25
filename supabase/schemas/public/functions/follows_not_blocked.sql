CREATE OR REPLACE FUNCTION public.follows_not_blocked()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if exists (select 1 from public.blocks b
              where (b.user_id = new.follower_id and b.target_id = new.followee_id)
                 or (b.user_id = new.followee_id and b.target_id = new.follower_id)) then
    raise exception 'You can’t send this person a request.' using errcode = '42501';
  end if;
  return new;
end;$function$;

REVOKE ALL ON FUNCTION "public"."follows_not_blocked"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."follows_not_blocked"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."follows_not_blocked"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."follows_not_blocked"() TO "service_role";
