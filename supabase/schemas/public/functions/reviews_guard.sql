CREATE OR REPLACE FUNCTION public.reviews_guard()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if (select m.release_date from public.media m where m.id = new.media_id) > current_date then
    raise exception 'This isn’t out yet.' using errcode = '23514';
  end if;
  new.title := nullif(btrim(new.title), '');
  new.body := nullif(btrim(new.body), '');
  return new;
end;$function$;

REVOKE ALL ON FUNCTION "public"."reviews_guard"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."reviews_guard"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."reviews_guard"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."reviews_guard"() TO "service_role";
