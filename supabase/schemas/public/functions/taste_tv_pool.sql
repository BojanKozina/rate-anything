CREATE OR REPLACE FUNCTION public.taste_tv_pool (
  p_seed_id         bigint,
  p_want_per_medium integer DEFAULT 24
)
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  SET statement_timeout TO '15s'
  AS $function$
  with seed_info as materialized (
    select m.id,
           m.name,
           m.media_type,
           coalesce(to_char(m.release_date, 'YYYY'), '') as year,
           (select a.path from public.media_assets a
             where a.media_id = m.id and a.asset_type = 'cover' and a.path not ilike '%nophoto%'
             order by a."position", a.id limit 1) as cover,
           m.series_id,
           coalesce(
             nullif(lower(trim(m.series_name)), ''),
             nullif(lower(trim((regexp_match(m.name, '\(([^,()]+),\s*#\d+[^)]*\)$'))[1])), '')
           ) as series_key,
           regexp_replace(lower(trim(m.name)), '\s*\([^)]*\)\s*$', '') as clean_title,
           trim(regexp_replace(regexp_replace(lower(trim(m.name)), '\s*\([^)]*\)\s*$', ''), '\s*(:.*|\s+\d+|\s+(ii|iii|iv|vi|vii|viii))$', '')) as root_title,
           m.embedding
    from public.media m
    where m.id = p_seed_id
    limit 1
  ),
  seed_dims as materialized (
    select row_number() over (order by mt.accuracy desc, coalesce(t.idf, 1.0) desc, t.id) - 1 as ord,
           t.id as theme_id,
           t.name as theme_name,
           mt.accuracy::real as acc,
           least(100, greatest(0, round(mt.accuracy * 100)::integer)) as start_val,
           least(0.88::real, power(coalesce(t.idf, 1.0), 0.75))::real as w_core
    from public.media_themes mt
    join public.themes t on t.id = mt.theme_id
    where mt.media_id = p_seed_id
      and mt.accuracy >= 0.20
    order by mt.accuracy desc, coalesce(t.idf, 1.0) desc, t.id
    limit 10
  ),
  my_logged as materialized (
    select um.media_id,
           m.media_type,
           m.series_id,
           coalesce(
             nullif(lower(trim(m.series_name)), ''),
             nullif(lower(trim((regexp_match(m.name, '\(([^,()]+),\s*#\d+[^)]*\)$'))[1])), '')
           ) as series_key,
           regexp_replace(lower(trim(m.name)), '\s*\([^)]*\)\s*$', '') as clean_title,
           trim(regexp_replace(regexp_replace(lower(trim(m.name)), '\s*\([^)]*\)\s*$', ''), '\s*(:.*|\s+\d+|\s+(ii|iii|iv|vi|vii|viii))$', '')) as root_title
    from public.user_media um
    join public.media m on m.id = um.media_id
    where um.user_id = (select auth.uid())
  ),
  raw_per_kind as (
    select sub.pick_id
    from unnest(array['game', 'movie', 'book']::public.media_type[]) as k(kind)
    cross join lateral (
      select agg.pick_id
      from (
        select mt.media_id as pick_id,
               sum(sd.acc * sd.w_core * mt.accuracy)::real as dot_st
        from seed_dims sd
        join public.media_themes mt on mt.theme_id = sd.theme_id
          -- rank theme matches within each medium, so games and movies cannot crowd books out
          join public.media mk on mk.id = mt.media_id and mk.media_type = k.kind
        where sd.ord < 6
          and mt.accuracy >= 0.28
          and mt.media_id <> p_seed_id
        group by mt.media_id
        order by sum(sd.acc * sd.w_core * mt.accuracy) desc
        limit 450
      ) agg
      join public.media m on m.id = agg.pick_id
      where m.media_type = k.kind
        and (
          coalesce(m.source_rating_count, m.external_rating_count) is null
          or (m.media_type = 'game' and coalesce(m.source_rating_count, m.external_rating_count) >= 10)
          or (m.media_type = 'movie' and coalesce(m.source_rating_count, m.external_rating_count) >= 50)
          or (m.media_type = 'book' and coalesce(m.source_rating_count, m.external_rating_count) >= 10)
        )
        and (coalesce(m.source_rating, m.external_rating) is null or coalesce(m.source_rating, m.external_rating) >= 58)
      order by agg.dot_st desc
      limit 42
    ) sub
  ),
  neural_all as (
    select m.id as pick_id
    from seed_info s
    cross join lateral (
      select m.id
      from public.media m
      where s.embedding is not null
        and m.embedding is not null
        and m.id <> s.id
      order by m.embedding operator(extensions.<=>) s.embedding asc
      limit 40
    ) m
  ),
  neural_per_kind as (
    select m.id as pick_id
    from seed_info s
    cross join unnest(array['game', 'movie', 'book']::public.media_type[]) as k(kind)
    cross join lateral (
      select m.id
      from public.media m
      where s.embedding is not null
        and m.embedding is not null
        and m.id <> s.id
        and m.media_type = k.kind
      order by m.embedding operator(extensions.<=>) s.embedding asc
      limit 24
    ) m
  ),
  cand_ids as materialized (
    select pick_id from raw_per_kind
    union
    select pick_id from neural_all
    union
    select pick_id from neural_per_kind
  ),
  eligible as materialized (
    select m.id,
           m.name,
           m.media_type,
           coalesce(to_char(m.release_date, 'YYYY'), '') as year,
           coalesce(m.source_rating, m.external_rating) as external_rating,
           coalesce(m.source_rating_count, m.external_rating_count) as external_rating_count,
           m.embedding,
           coalesce(
             case when m.series_id is not null then 'sid:' || m.series_id::text end,
             nullif(lower(trim(m.series_name)), ''),
             nullif(lower(trim((regexp_match(m.name, '\(([^,()]+),\s*#\d+[^)]*\)$'))[1])), ''),
             nullif(trim(regexp_replace(
               regexp_replace(regexp_replace(lower(trim(m.name)), '\s*\([^)]*\)\s*$', ''), '\s*:.*$', ''),
               '\s+(\d+|ii|iii|iv|vi|vii|viii)$', ''
             )), ''),
             m.id::text
           ) as pick_franchise
    from cand_ids ci
    join public.media m on m.id = ci.pick_id
    cross join seed_info sr
    where m.id <> sr.id
      and (
        coalesce(m.source_rating_count, m.external_rating_count) is null
        or (m.media_type = 'game' and coalesce(m.source_rating_count, m.external_rating_count) >= 10)
        or (m.media_type = 'movie' and coalesce(m.source_rating_count, m.external_rating_count) >= 50)
        or (m.media_type = 'book' and coalesce(m.source_rating_count, m.external_rating_count) >= 10)
      )
      and (coalesce(m.source_rating, m.external_rating) is null or coalesce(m.source_rating, m.external_rating) >= 58)
      and not (m.media_type = 'book' and (
        coalesce(m.series_position, 1) > 1
        or m.name ~* ('(?:,\s*|\s)#\s*([2-9]|[1-9][0-9]+|0\.[0-9]+|[0-9]+\.[0-9]+|[0-9]+\s*[-' || chr(8211) || '])\s*(?:;|\)|$)')
        or m.name ~* '\m(?:vol\.?|volume|book|part)\s*0*([2-9]|[1-9][0-9]+)\M'
      ))
      and not (m.media_type in ('movie', 'game') and (
        coalesce(m.series_position, 1) > 1
        or m.name ~* '\m(?:part|pt\.?|vol\.?|volume|chapter)\s*0*(?:[2-9]|[1-9][0-9]+|ii|iii|iv|v|vi|vii|viii|ix|two|three|four|five)\M'
        or regexp_replace(m.name, '\s*\([^)]*\)\s*$', '') ~* '(?:\S\s+(?:ii|iii|iv|vi|vii|viii)(?:\s*:|\s*$)|[^0-9\s]\s+[2-5](?:\s*:|\s+-\s+|\s*$))'
      ))
      -- coalesce: a title with no series is "not the same series", not unknown (NOT unknown drops the row)
      and not coalesce((
        m.media_type = sr.media_type and (
          (sr.series_id is not null and m.series_id = sr.series_id)
          or (sr.series_key is not null and sr.series_key = coalesce(nullif(lower(trim(m.series_name)), ''), nullif(lower(trim((regexp_match(m.name, '\(([^,()]+),\s*#\d+[^)]*\)$'))[1])), '')))
          or sr.root_title = trim(regexp_replace(regexp_replace(lower(trim(m.name)), '\s*\([^)]*\)\s*$', ''), '\s*(:.*|\s+\d+|\s+(ii|iii|iv|vi|vii|viii))$', ''))
        )
      ), false)
      and not (
        m.media_type = 'book' and sr.media_type = 'book' and exists (
          select 1 from public.media_credits mc1
          join public.media_credits mc2 on mc2.person_id = mc1.person_id and mc2.role = 'author'
          where mc1.media_id = sr.id and mc1.role = 'author' and mc2.media_id = m.id
        )
      )
      and not exists (
        select 1 from my_logged lt
        where lt.media_id = m.id
           or (
             lt.media_type = m.media_type and (
               lt.clean_title = regexp_replace(lower(trim(m.name)), '\s*\([^)]*\)\s*$', '')
               or (lt.series_id is not null and m.series_id = lt.series_id)
               or (lt.series_key is not null and lt.series_key = coalesce(nullif(lower(trim(m.series_name)), ''), nullif(lower(trim((regexp_match(m.name, '\(([^,()]+),\s*#\d+[^)]*\)$'))[1])), '')))
               or lt.root_title = trim(regexp_replace(regexp_replace(lower(trim(m.name)), '\s*\([^)]*\)\s*$', ''), '\s*(:.*|\s+\d+|\s+(ii|iii|iv|vi|vii|viii))$', ''))
             )
           )
      )
      and not exists (
        select 1 from public.recommendation_feedback rf
        where rf.user_id = (select auth.uid()) and rf.media_id = m.id
      )
  ),
  scored as (
    select e.id,
           e.name as title,
           e.media_type as kind,
           e.year,
           e.external_rating as rating,
           e.pick_franchise,
           coalesce((
             select jsonb_agg(round(coalesce(mt.accuracy, 0.0)::numeric, 3) order by sd.ord)
             from seed_dims sd
             left join public.media_themes mt
               on mt.media_id = e.id and mt.theme_id = sd.theme_id
           ), '[]'::jsonb) as vec,
           (
             0.55::real * (
               1.0::real - coalesce((
                 select avg(abs(coalesce(mt.accuracy, 0.0) - sd.acc))
                 from seed_dims sd
                 left join public.media_themes mt
                   on mt.media_id = e.id and mt.theme_id = sd.theme_id
               ), 0.5::real)
             )
             + 0.45::real * (
               case when sr.embedding is not null and e.embedding is not null
                 then least(1.0::real, greatest(0.0::real, ((1.0 - (sr.embedding operator(extensions.<=>) e.embedding))::real - 0.68::real) / 0.26::real))
                 else 0.4::real
               end
             )
           )::real as base_score
    from eligible e
    cross join seed_info sr
  ),
  deduped as (
    select sc.*,
           row_number() over (partition by sc.kind, sc.pick_franchise order by sc.base_score desc) as fran_rn
    from scored sc
  ),
  per_kind as (
    select d.*,
           row_number() over (partition by d.kind order by d.base_score desc) as kind_rn
    from deduped d
    where d.fran_rn = 1
  ),
  final_pool as (
    select pk.id,
           pk.title,
           pk.kind,
           pk.year,
           pk.rating,
           round(pk.base_score::numeric, 4)::real as base_score,
           (select a.path from public.media_assets a
             where a.media_id = pk.id and a.asset_type = 'cover' and a.path not ilike '%nophoto%'
             order by a."position", a.id limit 1) as cover,
           pk.vec
    from per_kind pk
    where pk.kind_rn <= greatest(8, least(40, coalesce(p_want_per_medium, 24)))
    order by pk.base_score desc
  )
  select jsonb_build_object(
    'seed', (
      select jsonb_build_object(
        'id', s.id,
        'title', s.name,
        'kind', s.media_type,
        'year', s.year,
        'cover', s.cover,
        'dims', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', sd.theme_id,
            'name', sd.theme_name,
            'start', sd.start_val
          ) order by sd.ord)
          from seed_dims sd
        ), '[]'::jsonb)
      )
      from seed_info s
    ),
    'candidates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', fp.id,
        'title', fp.title,
        'kind', fp.kind,
        'year', fp.year,
        'rating', fp.rating,
        'baseScore', fp.base_score,
        'cover', fp.cover,
        'vec', fp.vec
      ) order by fp.base_score desc)
      from final_pool fp
    ), '[]'::jsonb)
  );
$function$;

REVOKE ALL ON FUNCTION "public"."taste_tv_pool"(bigint, integer) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."taste_tv_pool"(bigint, integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."taste_tv_pool"(bigint, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."taste_tv_pool"(bigint, integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."taste_tv_pool"(bigint, integer) TO "service_role";
