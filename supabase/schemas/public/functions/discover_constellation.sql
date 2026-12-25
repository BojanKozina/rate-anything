CREATE OR REPLACE FUNCTION public.discover_constellation (
  media_filter text    DEFAULT 'all'::text,
  want_seeds   integer DEFAULT 6,
  per_seed     integer DEFAULT 2
)
  RETURNS TABLE (
    seed_id       bigint,
    seed_title    text,
    seed_kind     public.media_type,
    seed_cover    text,
    seed_rating   numeric,
    pick_id       bigint,
    pick_title    text,
    pick_kind     public.media_type,
    pick_cover    text,
    pick_year     text,
    pick_rating   real,
    match         integer,
    reason        text,
    shared_themes text[],
    theme_score   real,
    taste_score   real,
    svd_score     real,
    neural_score  real,
    seed_themes   jsonb,
    pick_themes   jsonb
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  SET statement_timeout TO '25s'
  AS $function$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_filter text := coalesce(nullif(trim(media_filter), ''), 'all');
  v_seeds integer := greatest(1, least(12, coalesce(want_seeds, 6)));
  v_per integer := greatest(1, least(6, coalesce(per_seed, 2)));
  -- spare seeds stand in for ones that end up with no picks
  v_ask integer := least(12, greatest(1, least(12, coalesce(want_seeds, 6))) * 2);
  v_ver constant integer := 10;
  v_um_sig text;
  v_rf_sig text;
  v_cat_sig text;
  v_sig text;
  v_rows jsonb;
begin
  if v_uid is null then
    return;
  end if;

  select coalesce(count(*)::text, '0')
         || ':' || coalesce(to_char(max(um.last_event_at), 'YYYYMMDDHH24MISSMS'), 'none')
         || ':' || coalesce(sum(coalesce(um.rating, 0))::text, '0')
         || ':' || coalesce(count(*) filter (where um.favourited)::text, '0')
         || ':' || coalesce(count(*) filter (where um.status = 'gave_up')::text, '0')
  into v_um_sig
  from public.user_media um
  where um.user_id = v_uid;

  select coalesce(count(*)::text, '0')
         || ':' || coalesce(to_char(max(rf.created_at), 'YYYYMMDDHH24MISSMS'), 'none')
  into v_rf_sig
  from public.recommendation_feedback rf
  where rf.user_id = v_uid;

  select coalesce(to_char(max(dc.last_pulled_at), 'YYYYMMDDHH24MISS'), '0')
  into v_cat_sig
  from public.discover_cache dc;

  v_sig := 'v' || v_ver::text || ':' || v_um_sig || '|' || v_rf_sig || '|' || v_cat_sig;

  select duc.rows_json
  into v_rows
  from public.discover_user_cache duc
  where duc.user_id = v_uid
    and duc.media_filter = v_filter
    and duc.want_seeds = v_seeds
    and duc.per_seed = v_per
    and duc.cache_version = v_ver
    and duc.shelf_sig = v_sig
    and duc.cached_at > now() - interval '12 hours';

  if v_rows is null then
    select coalesce(jsonb_agg(to_jsonb(t) - 'seed_rank' order by t.ord), '[]'::jsonb)
    into v_rows
    from (
      select k.*
      from (
        select r.*,
               -- seeds numbered by where their first pick appears, so the compute's order is kept
               dense_rank() over (order by r.seed_first) as seed_rank
        from (
          select x.*,
                 min(x.ord) over (partition by x.seed_id) as seed_first
          from (
            select row_number() over () as ord, c.*
            from public.discover_constellation_compute(v_filter, v_ask, v_per) c
          ) x
        ) r
      ) k
      where k.seed_rank <= v_seeds
    ) t;
    -- seed_first is a helper column too; drop it from the saved rows
    select coalesce(jsonb_agg(e - 'seed_first' order by (e->>'ord')::bigint), '[]'::jsonb)
    into v_rows
    from jsonb_array_elements(v_rows) e;

    insert into public.discover_user_cache (
      user_id, media_filter, want_seeds, per_seed, cache_version, shelf_sig, rows_json, cached_at
    )
    values (v_uid, v_filter, v_seeds, v_per, v_ver, v_sig, v_rows, now())
    on conflict on constraint discover_user_cache_pkey do update
      set cache_version = excluded.cache_version,
          shelf_sig = excluded.shelf_sig,
          rows_json = excluded.rows_json,
          cached_at = excluded.cached_at;
  end if;

  return query
  select r.seed_id,
         r.seed_title,
         r.seed_kind,
         coalesce(nullif(r.seed_cover, ''), (
           select a.path from public.media_assets a
           where a.media_id = r.seed_id and a.asset_type = 'cover' and a.path not ilike '%nophoto%'
           order by a."position", a.id limit 1
         )) as seed_cover,
         r.seed_rating,
         r.pick_id,
         r.pick_title,
         r.pick_kind,
         coalesce(nullif(r.pick_cover, ''), (
           select a.path from public.media_assets a
           where a.media_id = r.pick_id and a.asset_type = 'cover' and a.path not ilike '%nophoto%'
           order by a."position", a.id limit 1
         )) as pick_cover,
         r.pick_year,
         r.pick_rating,
         r.match,
         r.reason,
         coalesce(r.shared_themes, '{}'::text[]) as shared_themes,
         r.theme_score,
         r.taste_score,
         r.svd_score,
         r.neural_score,
         coalesce(r.seed_themes, '{}'::jsonb) as seed_themes,
         coalesce(r.pick_themes, '{}'::jsonb) as pick_themes
  from jsonb_to_recordset(v_rows) as r(
    seed_id bigint,
    seed_title text,
    seed_kind public.media_type,
    seed_cover text,
    seed_rating numeric,
    pick_id bigint,
    pick_title text,
    pick_kind public.media_type,
    pick_cover text,
    pick_year text,
    pick_rating real,
    match integer,
    reason text,
    shared_themes text[],
    theme_score real,
    taste_score real,
    svd_score real,
    neural_score real,
    seed_themes jsonb,
    pick_themes jsonb
  );
end;
$function$;

REVOKE ALL ON FUNCTION "public"."discover_constellation"(text, integer, integer) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."discover_constellation"(text, integer, integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."discover_constellation"(text, integer, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."discover_constellation"(text, integer, integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."discover_constellation"(text, integer, integer) TO "service_role";
