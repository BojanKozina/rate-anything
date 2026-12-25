CREATE OR REPLACE FUNCTION public.notif_allowed (
  p_recipient uuid,
  p_actor     uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select p_recipient <> p_actor
    and not exists (
      select 1 from public.blocks b
      where (b.user_id = p_recipient and b.target_id = p_actor)
         or (b.user_id = p_actor and b.target_id = p_recipient)
    )
    and not exists (
      select 1 from public.mutes m
      where m.user_id = p_recipient and m.target_id = p_actor
    );
$function$;

REVOKE ALL ON FUNCTION "public"."notif_allowed"(uuid, uuid) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."notif_allowed"(uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."notif_allowed"(uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."notif_allowed"(uuid, uuid) TO "service_role";
