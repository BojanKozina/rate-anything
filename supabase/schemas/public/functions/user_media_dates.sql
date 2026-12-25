CREATE OR REPLACE FUNCTION public.user_media_dates()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare rel date;
begin
  select m.release_date into rel from public.media m where m.id = new.media_id;
  if rel > current_date and (new.status <> 'not_started' or new.rating is not null) then
    raise exception 'This isn’t out yet.' using errcode = '23514';
  end if;
  if new.finished_at > now() + interval '1 day' then
    raise exception 'A finish date can’t be in the future.' using errcode = '23514';
  end if;
  if rel is not null and new.finished_at is not null
     and date_trunc(coalesce(new.finished_precision, 'day'), new.finished_at)
       < date_trunc(coalesce(new.finished_precision, 'day'), rel::timestamptz) then
    raise exception 'A finish date can’t be before the release.' using errcode = '23514';
  end if;
  return new;
end;$function$;

REVOKE ALL ON FUNCTION "public"."user_media_dates"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."user_media_dates"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."user_media_dates"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."user_media_dates"() TO "service_role";
