CREATE OR REPLACE FUNCTION public.follows_ids_frozen()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
begin
  if new.follower_id <> old.follower_id or new.followee_id <> old.followee_id then
    raise exception 'follows: the pair cannot be changed, only accepted or removed';
  end if;
  return new;
end $function$;

REVOKE ALL ON FUNCTION "public"."follows_ids_frozen"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."follows_ids_frozen"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."follows_ids_frozen"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."follows_ids_frozen"() TO "service_role";
