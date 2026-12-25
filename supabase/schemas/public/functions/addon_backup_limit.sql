CREATE OR REPLACE FUNCTION public.addon_backup_limit()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
begin
  if exists (
    select 1 from public.addon_backup b
    where b.user_id in (select user_id from added)
    group by b.user_id having count(*) > 10000
  ) then
    raise exception 'The add-on backup is full (10,000 titles).' using errcode = 'P0001';
  end if;
  return null;
end $function$;

REVOKE ALL ON FUNCTION "public"."addon_backup_limit"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."addon_backup_limit"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."addon_backup_limit"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."addon_backup_limit"() TO "service_role";
