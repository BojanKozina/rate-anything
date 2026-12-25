CREATE OR REPLACE FUNCTION public.profiles_username_free()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if (tg_op = 'INSERT' or new.username is distinct from old.username)
     and lower(new.username) = any (array['admin','administrator','rateanything','support','help','about','api',
       'profile','profiles','settings','login','signup','signin','logout','root','me','you','new','search','home',
       'notifications','marketplace']) then
    raise exception 'That username is reserved.' using errcode = '23514';
  end if;
  return new;
end;$function$;

REVOKE ALL ON FUNCTION "public"."profiles_username_free"() FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."profiles_username_free"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."profiles_username_free"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."profiles_username_free"() TO "service_role";
