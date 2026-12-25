CREATE OR REPLACE FUNCTION public.dev_save_settings (
  p_maintenance boolean,
  p_message     text,
  p_min_version text,
  p_banner_on   boolean,
  p_banner_tone text,
  p_banner_text text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  perform public.dev_guard();
  update public.app_settings set
    -- a banner is new when it goes on, or its words or tone change; closing one
    -- remembers this, so the same words posted again later show again
    banner_at = case when p_banner_on and (not banner_on or banner_text <> btrim(p_banner_text) or banner_tone <> p_banner_tone)
                     then now() else banner_at end,
    maintenance = p_maintenance, maintenance_msg = btrim(p_message), min_version = btrim(p_min_version),
    banner_on = p_banner_on, banner_tone = p_banner_tone, banner_text = btrim(p_banner_text),
    updated_at = now(), updated_by = auth.uid()
  where id;  -- the one row; Supabase refuses an UPDATE with no WHERE
  insert into public.dev_log (dev_id, action, detail)
  values (auth.uid(), 'save_settings', jsonb_build_object(
    'maintenance', p_maintenance, 'min_version', p_min_version, 'banner_on', p_banner_on,
    'banner_tone', p_banner_tone, 'banner_text', p_banner_text));
end $function$;

REVOKE ALL ON FUNCTION "public"."dev_save_settings"(boolean, text, text, boolean, text, text) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."dev_save_settings"(boolean, text, text, boolean, text, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."dev_save_settings"(boolean, text, text, boolean, text, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_save_settings"(boolean, text, text, boolean, text, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."dev_save_settings"(boolean, text, text, boolean, text, text) TO "service_role";
