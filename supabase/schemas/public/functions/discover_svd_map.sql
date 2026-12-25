CREATE OR REPLACE FUNCTION public.discover_svd_map (
  pick_ids bigint[] DEFAULT '{}'::bigint[]
)
  RETURNS TABLE (
    node_id bigint,
    title   text,
    kind    public.media_type,
    role    text,
    cover   text,
    rating  numeric,
    svd     real[]
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  with logged_rows as (
    select m.id as node_id,
           m.name as title,
           m.media_type as kind,
           case when um.favourited or um.rating >= 4.0 then 'seed' else 'logged' end as role,
           (select a.path from public.media_assets a
             where a.media_id = m.id and a.asset_type = 'cover' and a.path not ilike '%nophoto%'
             order by a."position", a.id limit 1) as cover,
           coalesce(um.rating, case when um.favourited then 5.0 else 3.5 end)::numeric as rating,
           case
             when m.embedding is not null
               then string_to_array(trim(both '[]' from m.embedding::text), ',')::real[]
             else m.svd
           end as svd
    from public.user_media um
    join public.media m on m.id = um.media_id
    where um.user_id = (select auth.uid())
      and (m.embedding is not null or m.svd is not null)
  ),
  pick_rows as (
    select m.id as node_id,
           m.name as title,
           m.media_type as kind,
           'pick'::text as role,
           (select a.path from public.media_assets a
             where a.media_id = m.id and a.asset_type = 'cover' and a.path not ilike '%nophoto%'
             order by a."position", a.id limit 1) as cover,
           m.external_rating::numeric as rating,
           case
             when m.embedding is not null
               then string_to_array(trim(both '[]' from m.embedding::text), ',')::real[]
             else m.svd
           end as svd
    from public.media m
    where m.id = any(pick_ids)
      and (m.embedding is not null or m.svd is not null)
  )
  select * from logged_rows
  union all
  select * from pick_rows;
$function$;

REVOKE ALL ON FUNCTION "public"."discover_svd_map"(bigint[]) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."discover_svd_map"(bigint[]) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."discover_svd_map"(bigint[]) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."discover_svd_map"(bigint[]) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."discover_svd_map"(bigint[]) TO "service_role";
