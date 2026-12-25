CREATE OR REPLACE FUNCTION public.follows_request_gate()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  rule text;
begin
  -- answering someone who already asked you is always fine
  if exists (select 1 from public.follows f where f.follower_id = new.followee_id and f.followee_id = new.follower_id) then
    return new;
  end if;
  select p.friend_requests into rule from public.profiles p where p.id = new.followee_id;
  if rule = 'nobody' then
    raise exception 'They aren’t taking friend requests.' using errcode = '42501';
  end if;
  if rule = 'fof' and not exists (
    select 1 from public.friend_ids(new.followee_id) a join public.friend_ids(new.follower_id) b on a = b
  ) then
    raise exception 'They only take requests from friends of friends.' using errcode = '42501';
  end if;
  return new;
end $function$;

REVOKE ALL ON FUNCTION "public"."follows_request_gate"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."follows_request_gate"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."follows_request_gate"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."follows_request_gate"() TO "service_role";
