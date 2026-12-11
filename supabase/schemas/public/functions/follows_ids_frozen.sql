-- The followee may accept, reject or demote a follower, which is an UPDATE on their
-- row. A policy chooses rows, not columns, so that same UPDATE could also point the
-- row at a different follower — a follower who never asked, with the follow showing
-- on both sides. Not SECURITY DEFINER: it reads nothing and needs no privilege.
CREATE OR REPLACE FUNCTION public.follows_ids_frozen ()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$begin
  if new.follower_id <> old.follower_id or new.followee_id <> old.followee_id then
    raise exception 'follows: the pair cannot be changed, only accepted or removed';
  end if;
  return new;
end;$function$;

GRANT EXECUTE ON FUNCTION "public"."follows_ids_frozen"() TO PUBLIC, "anon", "authenticated";

GRANT EXECUTE ON FUNCTION "public"."follows_ids_frozen"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."follows_ids_frozen"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."follows_ids_frozen"() TO "postgres";
