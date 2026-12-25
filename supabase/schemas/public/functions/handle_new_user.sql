CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  base text;
begin
  -- the terms say 16+; the signup form asks, and this is where it is enforced
  if coalesce(new.raw_user_meta_data ->> 'over_16', '') <> 'true' then
    raise exception 'You need to be at least 16 to make an account.' using errcode = '22023';
  end if;
  base := lower(coalesce(
    nullif(new.raw_user_meta_data ->> 'username', ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    ''
  ));
  base := regexp_replace(base, '[^a-z0-9._]', '', 'g');
  base := regexp_replace(base, '^[._]+|[._]+$', '', 'g');
  base := left(base, 20);

  if char_length(base) < 3 then
    base := 'user' || left(replace(new.id::text, '-', ''), 10);
  end if;

  -- Two people whose emails share a local part would collide on the index above
  -- and the signup would fail. The uuid prefix is what makes it theirs.
  if exists (select 1 from public.profiles p where lower(p.username) = base) then
    base := left(base, 14) || left(replace(new.id::text, '-', ''), 5);
  end if;

  insert into public.profiles (id, username) values (new.id, base);
  return new;
end;$function$;

REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO "service_role";
