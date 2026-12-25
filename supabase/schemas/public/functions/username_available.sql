CREATE OR REPLACE FUNCTION public.username_available (
  name text
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select lower(trim(name)) <> all (array[
           'admin','administrator','rateanything','support','help','about','api',
           'profile','profiles','settings','login','signup','signin','logout',
           'root','me','you','new','search','home','notifications','marketplace'
         ])
     and not exists (
           select 1 from public.profiles p
            where lower(p.username) = lower(trim(name))
              and p.id <> auth.uid()
         );
$function$;

REVOKE ALL ON FUNCTION "public"."username_available"(text) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."username_available"(text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."username_available"(text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."username_available"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."username_available"(text) TO "service_role";
