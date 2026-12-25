CREATE OR REPLACE FUNCTION public.reports_guard()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if new.target_review_id is not null and not exists (
       select 1 from public.reviews r where r.id = new.target_review_id and r.user_id = new.target_user_id) then
    raise exception 'That review isn’t theirs.' using errcode = '22023';
  end if;
  -- PT429 is PostgREST's way to answer 429 Too Many Requests
  if (select count(*) from public.reports
       where reporter_id = new.reporter_id and created_at > now() - interval '1 hour') >= 5
  or (select count(*) from public.reports
       where reporter_id = new.reporter_id and created_at > now() - interval '1 day') >= 20 then
    raise sqlstate 'PT429' using message = 'Too many reports. Try again later.';
  end if;
  new.note := nullif(btrim(new.note), '');
  return new;
end;$function$;

REVOKE ALL ON FUNCTION "public"."reports_guard"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."reports_guard"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."reports_guard"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."reports_guard"() TO "service_role";
