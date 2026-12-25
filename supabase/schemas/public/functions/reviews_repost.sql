CREATE OR REPLACE FUNCTION public.reviews_repost()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if new.user_id = (select auth.uid()) then
    if new.media_id <> old.media_id and public.review_removed(new.id) then
      raise exception 'A removed review stays on its title.';
    end if;
    update public.review_removals set lifted_at = now()
    where review_id = new.id and lifted_at is null and times < 2;
  end if;
  return new;
end $function$;

REVOKE ALL ON FUNCTION "public"."reviews_repost"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."reviews_repost"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."reviews_repost"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."reviews_repost"() TO "service_role";
