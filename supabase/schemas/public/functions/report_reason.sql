CREATE OR REPLACE FUNCTION public.report_reason (
  uid uuid,
  rid bigint
)
  RETURNS text
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select coalesce((
    select case rp.reason
      when 'spoiler' then 'Spoilers without a warning'
      when 'harass' then 'Harassing other people'
      when 'spam' then 'Spam'
      when 'profile' then 'Breaking the rules on their profile'
    end
    from public.reports rp
    where (rid is not null and rp.target_review_id = rid)
       or (rid is null and (rp.target_user_id = uid
                            or rp.target_review_id in (select r.id from public.reviews r where r.user_id = uid)))
    group by rp.reason
    having rp.reason <> 'other'
    order by count(*) desc
    limit 1), 'Breaking the community guidelines')
$function$;

REVOKE ALL ON FUNCTION "public"."report_reason"(uuid, bigint) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."report_reason"(uuid, bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."report_reason"(uuid, bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."report_reason"(uuid, bigint) TO "service_role";
