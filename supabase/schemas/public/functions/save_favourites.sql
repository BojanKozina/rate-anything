CREATE OR REPLACE FUNCTION public.save_favourites (
  favs jsonb
)
  RETURNS void
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
begin
  if jsonb_array_length(favs) > 4 then raise exception 'Up to 4 favourites.' using errcode = '23514'; end if;
  if exists (select 1 from jsonb_array_elements(favs) f
              where not exists (select 1 from public.user_media um
                                 where um.user_id = auth.uid() and um.media_id = (f->>'mediaId')::bigint)) then
    raise exception 'A favourite has to be in your library.' using errcode = '23514';
  end if;
  delete from public.profile_favourites p
   where p.user_id = auth.uid()
     and not exists (select 1 from jsonb_array_elements(favs) f
                      where (f->>'kind')::public.media_type = p.kind and (f->>'slot')::integer = p.slot and (f->>'mediaId')::bigint = p.media_id);
  insert into public.profile_favourites (user_id, kind, slot, media_id)
  select auth.uid(), (f->>'kind')::public.media_type, (f->>'slot')::integer, (f->>'mediaId')::bigint
  from jsonb_array_elements(favs) f
  where not exists (select 1 from public.profile_favourites p
                     where p.user_id = auth.uid() and p.kind = (f->>'kind')::public.media_type
                       and p.slot = (f->>'slot')::integer and p.media_id = (f->>'mediaId')::bigint);
end $function$;

REVOKE ALL ON FUNCTION "public"."save_favourites"(jsonb) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."save_favourites"(jsonb) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."save_favourites"(jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."save_favourites"(jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."save_favourites"(jsonb) TO "service_role";
