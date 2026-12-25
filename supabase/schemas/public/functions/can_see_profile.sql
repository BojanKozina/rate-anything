CREATE OR REPLACE FUNCTION public.can_see_profile (
  target uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select target = auth.uid()
      or (not public.blocked_with(target)
          and exists (select 1 from public.profiles p where p.id = target
                       and (p.visibility = 'public'
                            or (p.visibility = 'friends'
                                and exists (select 1 from public.follows f
                                             where f.accepted
                                               and ((f.follower_id = auth.uid() and f.followee_id = target)
                                                 or (f.follower_id = target and f.followee_id = auth.uid())))))));
$function$;

REVOKE ALL ON FUNCTION "public"."can_see_profile"(uuid) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."can_see_profile"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."can_see_profile"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."can_see_profile"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."can_see_profile"(uuid) TO "service_role";
