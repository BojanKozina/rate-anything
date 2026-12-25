CREATE OR REPLACE FUNCTION public.fold_title (
  t text
)
  RETURNS text
  LANGUAGE sql
  IMMUTABLE
  PARALLEL SAFE
  STRICT
  SET search_path TO ''
  AS $function$
  select btrim(replace(replace(replace(
    translate(lower(extensions.unaccent('extensions.unaccent'::regdictionary, t)),
      E'-/&_+:–—·|''’‘`´".,!?()[]#*%\\', '          '),
    '    ', ' '), '  ', ' '), '  ', ' '))
$function$;

GRANT EXECUTE ON FUNCTION "public"."fold_title"(text) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."fold_title"(text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."fold_title"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fold_title"(text) TO "service_role";
