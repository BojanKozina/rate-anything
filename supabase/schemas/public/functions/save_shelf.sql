CREATE OR REPLACE FUNCTION public.save_shelf (
  shelf       bigint,
  name        text,
  description text,
  is_private  boolean,
  items       bigint[]
)
  RETURNS bigint
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  me uuid := auth.uid();
  sid bigint := shelf;
  n text := btrim(coalesce(name, ''));
  d text := nullif(btrim(coalesce(description, '')), '');
  bad bigint;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if n = '' then raise exception 'Give the shelf a name.' using errcode = '23514'; end if;
  if char_length(n) > 40 then raise exception 'Keep the name under 40 characters.' using errcode = '23514'; end if;
  if char_length(coalesce(d, '')) > 140 then raise exception 'Keep the description under 140 characters.' using errcode = '23514'; end if;
  if coalesce(array_length(items, 1), 0) > 500 then raise exception 'A shelf holds up to 500 items.' using errcode = '23514'; end if;
  if (select count(distinct x) from unnest(items) x) <> coalesce(array_length(items, 1), 0) then
    raise exception 'An item is on the shelf twice.' using errcode = '23514';
  end if;
  -- only things in your own library
  select x into bad from unnest(items) x
   where not exists (select 1 from public.user_media um where um.user_id = me and um.media_id = x) limit 1;
  if bad is not null then raise exception 'Only things in your library can go on a shelf.' using errcode = '23514'; end if;

  if sid is null then
    if (select count(*) from public.shelves where user_id = me) >= 50 then
      raise exception 'You can have up to 50 shelves.' using errcode = '23514';
    end if;
    insert into public.shelves (user_id, name, description, private, position)
      values (me, n, d, coalesce(is_private, false),
              coalesce((select max(position) + 1 from public.shelves where user_id = me), 0))
      returning id into sid;
  else
    update public.shelves set name = n, description = d, private = coalesce(is_private, false), updated_at = now()
     where id = sid and user_id = me;
    if not found then raise exception 'No such shelf' using errcode = 'P0002'; end if;
    delete from public.shelf_items where shelf_id = sid;
  end if;

  insert into public.shelf_items (shelf_id, media_id, position)
    select sid, x, (o - 1)::int from unnest(items) with ordinality as t(x, o);
  return sid;
end $function$;

REVOKE ALL ON FUNCTION "public"."save_shelf"(bigint, text, text, boolean, bigint[]) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."save_shelf"(bigint, text, text, boolean, bigint[]) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."save_shelf"(bigint, text, text, boolean, bigint[]) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."save_shelf"(bigint, text, text, boolean, bigint[]) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."save_shelf"(bigint, text, text, boolean, bigint[]) TO "service_role";
