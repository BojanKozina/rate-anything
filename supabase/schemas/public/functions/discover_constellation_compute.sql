CREATE OR REPLACE FUNCTION public.discover_constellation_compute (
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
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  SET statement_timeout TO '25s'
  SET plan_cache_mode TO 'force_custom_plan'
  AS $function$
#variable_conflict use_column
begin
  return query
  with theme_w as materialized (
    select id,
           name,
           coalesce(axis, 'plot') as axis,
           (name in (
             'Time Travel', 'Robots & Mecha', 'Steampunk', 'Aliens & First Contact',
             'Virtual Reality', 'Dragons', 'Vampires', 'Zombies', 'Pirates & Nautical', 'Superheroes'
           )) as is_device,
           (coalesce(axis, 'plot') = 'feel' or name in (
             'Romance', 'Science Fiction', 'Post-Apocalyptic', 'Anime', 'Sports & Competition',
             'Robots & Mecha', 'Music & Rhythm', 'Family & Parenthood', 'Superheroes',
             'Magic & Wizards', 'Urban Fantasy', 'Coming of Age'
           )) as is_tone,
           (least(0.88::real, power(coalesce(idf, 1.0), 0.75)) * case when name in (
             'Time Travel', 'Robots & Mecha', 'Steampunk', 'Aliens & First Contact',
             'Virtual Reality', 'Dragons', 'Vampires', 'Zombies', 'Pirates & Nautical', 'Superheroes'
           ) then 0.55::real else 1.0::real end)::real as w_core,
           least(0.88::real, power(coalesce(idf, 1.0), 0.75))::real as w_taste
    from public.themes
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
  my_seeds as materialized (
    select ranked.media_id,
           ranked.name,
           ranked.media_type,
           ranked.cover,
           ranked.eff_rating,
           ranked.svd,
           ranked.cf_vec,
           ranked.embedding,
           ranked.series_id,
           ranked.series_key,
           ranked.root_title
    from (
      select m.id as media_id,
             m.name,
             m.media_type,
             m.svd,
             m.cf_vec,
             m.embedding,
             m.series_id,
             coalesce(
               nullif(lower(trim(m.series_name)), ''),
               nullif(lower(trim((regexp_match(m.name, '\(([^,()]+),\s*#\d+[^)]*\)$'))[1])), '')
             ) as series_key,
             trim(regexp_replace(regexp_replace(lower(trim(m.name)), '\s*\([^)]*\)\s*$', ''), '\s*(:.*|\s+\d+|\s+(ii|iii|iv|vi|vii|viii))$', '')) as root_title,
             coalesce(um.rating, case when um.favourited then 5.0 else 3.5 end) as eff_rating,
             case
               when um.favourited or um.rating >= 4.0 then 3
               when um.rating >= 3.0 then 2
               else 1
             end as tier,
             (select a.path from public.media_assets a
               where a.media_id = m.id and a.asset_type = 'cover' and a.path not ilike '%nophoto%'
               order by a."position", a.id limit 1) as cover,
             row_number() over (
               partition by m.media_type
               order by (case
                           when um.favourited or um.rating >= 4.0 then 3
                           when um.rating >= 3.0 then 2
                           else 1
                         end) desc,
                        (case when um.favourited then 1 else 0 end) desc,
                        coalesce(um.rating, 0) desc,
                        um.last_event_at desc nulls last
             ) as type_rank
      from public.user_media um
      join public.media m on m.id = um.media_id
      where um.user_id = (select auth.uid())
        and um.status <> 'gave_up'
        and (um.rating is null or um.rating >= 3.0 or um.favourited)
        and (
          select count(*) from public.media_themes mt
          where mt.media_id = m.id and mt.accuracy >= 0.25
        ) >= 2
    ) ranked
    order by ranked.tier desc, ranked.type_rank asc, ranked.eff_rating desc
    limit want_seeds
  ),
  user_taste as materialized (
    select mt.theme_id,
           sum(
             mt.accuracy * tw.w_taste * (
               case
                 when um.status = 'gave_up' then -0.9
                 when um.rating is not null then (um.rating - 3.25) + case when um.favourited then 0.5 else 0.0 end
                 when um.favourited then 1.0
                 else 0.25
               end
             )
           )::real as pref
    from public.user_media um
    join public.media_themes mt on mt.media_id = um.media_id
    join theme_w tw on tw.id = mt.theme_id
    where um.user_id = (select auth.uid())
    group by mt.theme_id
  ),
  taste_norm as materialized (
    select nullif(sqrt(sum(power(greatest(0.0, pref), 2))), 0)::real as norm
    from user_taste
  ),
  disliked_themes as materialized (
    select mt.theme_id, least(1.0::real, count(*)::real / 3.0::real) as hits
    from public.recommendation_feedback rf
    join public.media_themes mt on mt.media_id = rf.media_id
    where rf.user_id = (select auth.uid()) and mt.accuracy >= 0.4
      -- a theme your ratings already prove you like is never penalised by a dismissal
      and not exists (select 1 from user_taste ut where ut.theme_id = mt.theme_id and ut.pref >= 2.0)
    group by mt.theme_id
  ),
  seed_vecs as materialized (
    select s.media_id as seed_id,
           mt.theme_id,
           tw.name as theme_name,
           tw.axis,
           tw.is_tone,
           mt.accuracy as acc,
           (mt.accuracy * tw.w_core)::real as wt,
           row_number() over (partition by s.media_id order by mt.accuracy * tw.w_core desc) as seed_theme_rn
    from my_seeds s
    join public.media_themes mt on mt.media_id = s.media_id
    join theme_w tw on tw.id = mt.theme_id
  ),
  seed_norms as materialized (
    select seed_id,
           nullif(sqrt(sum(wt * wt)), 0)::real as norm,
           nullif(sqrt(sum(case when axis = 'plot' then wt * wt else 0.0 end)), 0)::real as norm_plot,
           nullif(sqrt(sum(case when axis = 'feel' then wt * wt else 0.0 end)), 0)::real as norm_feel,
           nullif(sqrt(sum(case when axis = 'mechanic' then wt * wt else 0.0 end)), 0)::real as norm_mech,
           count(*) filter (where acc >= 0.25) as rich_cnt,
           coalesce(sum(case when (is_tone or theme_name in ('Action & Adventure', 'Stealth')) and acc >= 0.78 then wt else 0.0 end), 0.0)::real as tone_mass_same,
           coalesce(sum(case when (is_tone or theme_name = 'Action & Adventure') and acc >= 0.78 then wt else 0.0 end), 0.0)::real as tone_mass_cross,
           coalesce(max(case when theme_name = 'Romance' then acc else 0.0 end), 0.0)::real as romance_acc,
           coalesce(max(case when theme_name = 'Coming of Age' then acc else 0.0 end), 0.0)::real as coa_acc,
           coalesce(max(case when theme_name in ('Stealth', 'Crime & Heist', 'Post-Apocalyptic', 'Horror', 'Noir', 'War & Military', 'Dystopian') then acc else 0.0 end), 0.0)::real as dark_acc,
           coalesce(max(case when theme_name = 'Action & Adventure' then acc else 0.0 end), 0.0)::real as action_acc,
           coalesce(max(case when theme_name = 'Magic & Wizards' then acc else 0.0 end), 0.0)::real as magic_acc,
           coalesce(max(case when theme_name = 'Fantasy' then acc else 0.0 end), 0.0)::real as fantasy_acc,
           coalesce(max(case when theme_name = 'Science Fiction' then acc else 0.0 end), 0.0)::real as sci_fi_acc,
           coalesce(max(case when theme_name = 'War & Military' then acc else 0.0 end), 0.0)::real as war_acc,
           coalesce(max(case when theme_name = 'Anime' then acc else 0.0 end), 0.0)::real as anime_acc,
           coalesce(max(case when theme_name = 'Stealth' then acc else 0.0 end), 0.0)::real as stealth_acc,
           coalesce(max(case when theme_name = 'Whimsical & Wondrous' then acc else 0.0 end), 0.0)::real as whimsy_acc,
           coalesce(max(case when theme_name = 'Historical' then acc else 0.0 end), 0.0)::real as hist_acc,
           coalesce(max(case when theme_name = 'Comedy' then acc else 0.0 end), 0.0)::real as comedy_acc,
           coalesce(max(case when theme_name = 'Cozy & Feel-Good' then acc else 0.0 end), 0.0)::real as cozy_acc,
           coalesce(max(case when theme_name in ('Drama', 'Philosophical & Existential', 'Psychological', 'Redemption') then acc else 0.0 end), 0.0)::real as drama_core_acc
    from seed_vecs
    group by seed_id
  ),
  -- Stage 1a: per-seed Top-N heapsort on high-accuracy theme overlap before touching media heap.
  seed_cand_raw as (
    select s.media_id as seed_id,
           sub.pick_id
    from my_seeds s
    cross join lateral (
      select agg.pick_id
      from (
        select mt.media_id as pick_id,
               sum(sv.wt * mt.accuracy * tw.w_core)::real as dot_st
        from seed_vecs sv
        join public.media_themes mt on mt.theme_id = sv.theme_id
        join theme_w tw on tw.id = sv.theme_id
        where sv.seed_id = s.media_id
          and sv.seed_theme_rn <= 6
          and sv.acc >= 0.35
          and mt.accuracy >= 0.38
          and mt.media_id <> s.media_id
        group by mt.media_id
        having count(*) >= 2
        order by sum(sv.wt * mt.accuracy * tw.w_core) desc
        limit 750
      ) agg
      join public.media m on m.id = agg.pick_id
      where (media_filter = 'all' or m.media_type::text = media_filter)
        and (
          coalesce(m.source_rating_count, m.external_rating_count) is null
          or (m.media_type = 'game' and coalesce(m.source_rating_count, m.external_rating_count) >= 10)
          or (m.media_type = 'movie' and coalesce(m.source_rating_count, m.external_rating_count) >= 50)
          or (m.media_type = 'book' and coalesce(m.source_rating_count, m.external_rating_count) >= 10)
        )
        and (coalesce(m.source_rating, m.external_rating) is null or coalesce(m.source_rating, m.external_rating) >= 58)
      order by row_number() over (partition by m.media_type order by agg.dot_st desc), agg.dot_st desc
      limit (case when media_filter = 'all' then 120 else 55 end)
    ) sub
  ),
  seed_cand_neural as (
    select s.media_id as seed_id,
           m.id as pick_id
    from my_seeds s
    cross join lateral (
      select m.id
      from public.media m
      where s.embedding is not null
        and m.embedding is not null
        and m.id <> s.media_id
        and (media_filter = 'all' or m.media_type::text = media_filter)
      order by m.embedding operator(extensions.<=>) s.embedding asc
      limit 25
    ) m
  ),
  seed_cand_shortlist as materialized (
    select seed_id, pick_id from seed_cand_raw
    union
    select seed_id, pick_id from seed_cand_neural
  ),
  shortlist_ids as materialized (
    select distinct pick_id from seed_cand_shortlist
  ),
  eligible as materialized (
    select m.id,
           m.name,
           m.media_type,
           coalesce(to_char(m.release_date, 'YYYY'), '') as pick_year,
           coalesce(m.source_rating, m.external_rating) as external_rating,
           coalesce(m.source_rating_count, m.external_rating_count) as external_rating_count,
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
    from shortlist_ids si
    join public.media m on m.id = si.pick_id
    join public.media_titles tk on tk.media_id = m.id
    where (
        coalesce(m.source_rating_count, m.external_rating_count) is null
        or (m.media_type = 'game' and coalesce(m.source_rating_count, m.external_rating_count) >= 10)
        or (m.media_type = 'movie' and coalesce(m.source_rating_count, m.external_rating_count) >= 50)
        or (m.media_type = 'book' and coalesce(m.source_rating_count, m.external_rating_count) >= 10)
      )
      and (coalesce(m.source_rating, m.external_rating) is null or coalesce(m.source_rating, m.external_rating) >= 58)
      and not tk.later_part
      and not exists (
        select 1 from my_logged lt
        where lt.media_id = m.id
           or (
             lt.media_type = m.media_type and (
               lt.clean_title = tk.clean_title
               or (lt.series_id is not null and m.series_id = lt.series_id)
               or (lt.series_key is not null and lt.series_key = tk.series_key)
               or lt.root_title = tk.root_title
             )
           )
      )
      and not exists (
        select 1 from public.recommendation_feedback rf
        where rf.user_id = (select auth.uid()) and rf.media_id = m.id
      )
  ),
  seed_cand_trimmed as materialized (
    select u.seed_id,
           u.pick_id,
           bool_and(s.media_type = e.media_type) as same_medium,
           bool_and(e.media_type = 'game') as pick_is_game,
           bool_and(e.media_type in ('game', 'movie')) as pick_is_screen,
           coalesce(sum(sv.wt * mt.accuracy * tw.w_core), 0.0)::real as dot_st,
           coalesce(sum(case when sv.axis = 'plot' then sv.wt * mt.accuracy * tw.w_core else 0.0 end), 0.0)::real as dot_plot,
           coalesce(sum(case when sv.axis = 'feel' then sv.wt * mt.accuracy * tw.w_core else 0.0 end), 0.0)::real as dot_feel,
           coalesce(sum(case when sv.axis = 'mechanic' then sv.wt * mt.accuracy * tw.w_core else 0.0 end), 0.0)::real as dot_mech,
           count(*) filter (where sv.acc >= 0.25 and mt.accuracy >= 0.25) as overlap_cnt,
           coalesce(sum(case when tw.is_tone and sv.acc >= 0.15 and mt.accuracy >= 0.65 then mt.accuracy * tw.w_core else 0.0 end), 0.0)::real as matched_cand_tone,
           coalesce(sum(case when (tw.is_tone or tw.name in ('Action & Adventure', 'Stealth')) and sv.acc >= 0.78 and mt.accuracy >= 0.15 then sv.wt else 0.0 end), 0.0)::real as matched_seed_tone_same,
           coalesce(sum(case when (tw.is_tone or tw.name = 'Action & Adventure') and sv.acc >= 0.78 and mt.accuracy >= 0.15 then sv.wt else 0.0 end), 0.0)::real as matched_seed_tone_cross,
           (array_agg(sv.theme_name order by sv.wt * mt.accuracy desc)
             filter (where sv.acc >= 0.22 and mt.accuracy >= 0.22))[1:3] as shared
    from seed_cand_shortlist u
    join my_seeds s on s.media_id = u.seed_id
    join eligible e on e.id = u.pick_id
    join seed_vecs sv on sv.seed_id = u.seed_id
    join public.media_themes mt on mt.media_id = u.pick_id and mt.theme_id = sv.theme_id
    join theme_w tw on tw.id = sv.theme_id
    group by u.seed_id, u.pick_id
    having count(*) filter (where sv.acc >= 0.25 and mt.accuracy >= 0.25) >= 1
  ),
  distinct_picks as materialized (
    select distinct pick_id from seed_cand_trimmed
  ),
  cand_norms as materialized (
    select dp.pick_id as media_id,
           nullif(sqrt(sum(power(mt.accuracy * tw.w_core, 2))), 0)::real as norm,
           nullif(sqrt(sum(case when tw.axis = 'plot' then power(mt.accuracy * tw.w_core, 2) else 0.0 end)), 0)::real as norm_plot,
           nullif(sqrt(sum(case when tw.axis = 'feel' then power(mt.accuracy * tw.w_core, 2) else 0.0 end)), 0)::real as norm_feel,
           nullif(sqrt(sum(case when tw.axis = 'mechanic' then power(mt.accuracy * tw.w_core, 2) else 0.0 end)), 0)::real as norm_mech,
           nullif(sqrt(sum(power(mt.accuracy * tw.w_taste, 2))), 0)::real as taste_cn,
           coalesce(sum(mt.accuracy * tw.w_taste * greatest(0.0, coalesce(ut.pref, 0.0))), 0.0)::real as dot_u,
           coalesce(sum(coalesce(dt.hits, 0.0) * mt.accuracy), 0.0)::real as dot_dismiss,
           coalesce(sum(case when tw.is_tone and mt.accuracy >= 0.65 then mt.accuracy * tw.w_core else 0.0 end), 0.0)::real as tone_mass,
           coalesce(max(case when tw.name = 'Romance' then mt.accuracy else 0.0 end), 0.0)::real as romance_acc,
           coalesce(max(case when tw.name = 'Coming of Age' then mt.accuracy else 0.0 end), 0.0)::real as coa_acc,
           coalesce(max(case when tw.name = 'Action & Adventure' then mt.accuracy else 0.0 end), 0.0)::real as action_acc,
           coalesce(max(case when tw.name = 'Magic & Wizards' then mt.accuracy else 0.0 end), 0.0)::real as magic_acc,
           coalesce(max(case when tw.name = 'Fantasy' then mt.accuracy else 0.0 end), 0.0)::real as fantasy_acc,
           coalesce(max(case when tw.name = 'War & Military' then mt.accuracy else 0.0 end), 0.0)::real as war_acc,
           coalesce(max(case when tw.name = 'Anime' then mt.accuracy else 0.0 end), 0.0)::real as anime_acc,
           coalesce(max(case when tw.name = 'Stealth' then mt.accuracy else 0.0 end), 0.0)::real as stealth_acc,
           coalesce(max(case when tw.name = 'Historical' then mt.accuracy else 0.0 end), 0.0)::real as hist_acc,
           coalesce(max(case when tw.name in ('Drama', 'Philosophical & Existential', 'Psychological', 'Redemption') then mt.accuracy else 0.0 end), 0.0)::real as drama_core_acc
    from distinct_picks dp
    join public.media_themes mt on mt.media_id = dp.pick_id
    join theme_w tw on tw.id = mt.theme_id
    left join user_taste ut on ut.theme_id = mt.theme_id
    left join disliked_themes dt on dt.theme_id = mt.theme_id
    group by dp.pick_id
  ),
  -- Stage 2: take top 24 prelim candidates per seed before running 64-dim cosine_svd + 384-dim neural
  top_prelim as (
    select sc.*,
           sn.rich_cnt as seed_rich_cnt,
           t_sc,
           u_eff,
           pen_dis,
           pen_mis,
           row_number() over (partition by sc.seed_id order by (0.54 * t_sc + 0.22 * u_eff - 0.08 * pen_dis - pen_mis) desc) as pre_rn
    from seed_cand_trimmed sc
    join seed_norms sn on sn.seed_id = sc.seed_id
    join cand_norms cn on cn.media_id = sc.pick_id
    cross join taste_norm tn
    cross join lateral (
      select
        least(1.0::real, greatest(0.0::real,
          (
            case
              when sc.same_medium and sn.norm_mech is not null and cn.norm_mech is not null then
                0.42::real * coalesce(sc.dot_plot / nullif(sn.norm_plot * cn.norm_plot, 0), sc.dot_st / nullif(sn.norm * cn.norm, 0), 0.0)
                + 0.34::real * (case when sn.norm_feel is not null and cn.norm_feel is not null then coalesce(sc.dot_feel / nullif(sn.norm_feel * cn.norm_feel, 0), 0.0) else coalesce(sc.dot_st / nullif(sn.norm * cn.norm, 0), 0.0) * 0.65::real end)
                + 0.24::real * coalesce(sc.dot_mech / nullif(sn.norm_mech * cn.norm_mech, 0), 0.0)
              else
                0.66::real * coalesce(sc.dot_plot / nullif(sn.norm_plot * cn.norm_plot, 0), sc.dot_st / nullif(sn.norm * cn.norm, 0), 0.0)
                + 0.34::real * (case when sn.norm_feel is not null and cn.norm_feel is not null then coalesce(sc.dot_feel / nullif(sn.norm_feel * cn.norm_feel, 0), 0.0) else coalesce(sc.dot_st / nullif(sn.norm * cn.norm, 0), 0.0) * 0.65::real end)
            end
          )
          * least(1.0::real, sc.overlap_cnt::real / least(3.0::real, greatest(1.0::real, sn.rich_cnt::real)))
        )) as t_sc,
        least(1.0::real, greatest(0.0::real,
          coalesce(cn.dot_u / nullif(cn.taste_cn * tn.norm, 0), 0.0)::real
        )) as u_raw,
        coalesce(cn.dot_dismiss / nullif(cn.norm, 0), 0.0)::real as pen_dis,
        least(0.56::real,
          0.22::real * coalesce(greatest(0.0::real, cn.tone_mass - sc.matched_cand_tone) / nullif(cn.norm, 0), 0.0)
          + 0.16::real * coalesce(
              greatest(0.0::real, (case when sc.same_medium then sn.tone_mass_same - sc.matched_seed_tone_same else sn.tone_mass_cross - sc.matched_seed_tone_cross end))
              / nullif(sn.norm, 0),
              0.0
            )
          -- Smooth excess-Romance penalty so YA romance picks don't hijack non-romance seeds
          + (case when cn.romance_acc >= 0.45 and (cn.romance_acc - greatest(sn.romance_acc, 0.10::real)) >= 0.25
                  then least(0.24::real, (cn.romance_acc - greatest(sn.romance_acc, 0.10::real) - 0.18::real) * 0.45::real)
                  else 0.0::real end)
          -- Gritty/dark/warfare seeds shouldn't skew toward soft Coming-of-Age or YA romance
          + (case when cn.coa_acc >= 0.72 and sn.coa_acc < 0.25 and least(sn.whimsy_acc, sn.fantasy_acc) < 0.60 and (sn.dark_acc >= 0.60 or sn.war_acc >= 0.70)
                  then 0.12::real else 0.0::real end)
          + (case when sn.war_acc >= 0.70 and least(sn.whimsy_acc, sn.fantasy_acc) < 0.60 and cn.war_acc < 0.25 and (cn.romance_acc >= 0.48 or cn.coa_acc >= 0.70)
                  then 0.10::real else 0.0::real end)
          -- Gameplay & fantasy/anime divergence (relative dominance gap so weak residual tags don't hide mismatch)
          + (case when sc.same_medium and sn.action_acc >= 0.78 and least(sn.stealth_acc, cn.stealth_acc) < 0.70 and (cn.action_acc < 0.45 or (sn.action_acc - cn.action_acc) >= 0.40)
                  then 0.18::real else 0.0::real end)
          + (case when sc.pick_is_screen and cn.magic_acc >= 0.80 and (cn.magic_acc - sn.magic_acc) >= 0.40 and sn.fantasy_acc < 0.50
                  then 0.16::real else 0.0::real end)
          + (case when sc.pick_is_screen and cn.fantasy_acc >= 0.85 and (sn.fantasy_acc < 0.45 or (sn.fantasy_acc <= 0.55 and sn.sci_fi_acc >= 0.50))
                  then 0.12::real else 0.0::real end)
          + (case when sc.pick_is_game and cn.anime_acc >= 0.70 and sn.anime_acc < 0.35
                  then 0.14::real else 0.0::real end)
          + (case when sn.action_acc < 0.25 and sn.drama_core_acc >= 0.85 and cn.action_acc >= 0.85 and cn.drama_core_acc < 0.25
                  then 0.18::real else 0.0::real end)
          + (case when (sn.comedy_acc >= 0.80 or sn.cozy_acc >= 0.70) and sn.war_acc < 0.40 and sn.hist_acc < 0.15 and (cn.war_acc >= 0.75 or cn.hist_acc >= 0.80)
                  then 0.14::real else 0.0::real end)
        ) as pen_mis
    ) calc1
    cross join lateral (
      -- Gate Taste DNA smoothly by direct seed overlap and attenuate if heavily penalized
      select (calc1.u_raw * least(1.0::real, greatest(0.0::real, (calc1.t_sc - 0.25::real) / 0.45::real)) * greatest(0.25::real, 1.0::real - calc1.pen_mis * 2.5::real))::real as u_eff
    ) calc2
  ),
  pair_scores as (
    select s.media_id as seed_id,
           s.name as seed_title,
           s.media_type as seed_kind,
           s.cover as seed_cover,
           s.eff_rating as seed_rating,
           e.id as pick_id,
           e.name as pick_title,
           e.media_type as pick_kind,
           e.pick_year,
           e.external_rating as pick_rating,
           e.pick_franchise,
           tp.t_sc as t_score,
           tp.u_eff as u_score,
           coalesce(svd_cos, 0.0::real) as s_score,
           coalesce(n_sc, 0.0::real) as n_score,
           tp.seed_rich_cnt,
           tp.pen_mis,
           tp.shared,
           (
             (
               case when n_sc is not null then 0.34::real else 0.0::real end * coalesce(n_sc, 0.0::real)
               + 0.36::real * tp.t_sc
               + case when svd_cos is not null then 0.14::real else 0.0::real end * coalesce(svd_cos, 0.0::real)
               + case when cf_cos is not null then 0.12::real else 0.0::real end * coalesce(cf_cos, 0.0::real)
             ) / nullif(
               case when n_sc is not null then 0.34::real else 0.0::real end
               + 0.36::real
               + case when svd_cos is not null then 0.14::real else 0.0::real end
               + case when cf_cos is not null then 0.12::real else 0.0::real end,
               0.0::real
             ) - tp.pen_mis
           )::real as direct_net,
           (
             (
               case when n_sc is not null then 0.34::real else 0.0::real end * coalesce(n_sc, 0.0::real)
               + 0.36::real * tp.t_sc
               + case when svd_cos is not null then 0.14::real else 0.0::real end * coalesce(svd_cos, 0.0::real)
               + case when cf_cos is not null then 0.12::real else 0.0::real end * coalesce(cf_cos, 0.0::real)
               + 0.12::real * tp.u_eff
             ) / nullif(
               case when n_sc is not null then 0.34::real else 0.0::real end
               + 0.36::real
               + case when svd_cos is not null then 0.14::real else 0.0::real end
               + case when cf_cos is not null then 0.12::real else 0.0::real end
               + 0.12::real,
               0.0::real
             )
             - 0.08 * tp.pen_dis
             - tp.pen_mis
             + 0.045::real * least(1.0::real, (ln(1.0 + greatest(0, coalesce(e.external_rating_count, 500))) / 9.2)::real)
             + greatest(-0.03::real, least(0.045::real, (coalesce(e.external_rating, 70.0) - 68.0) / 650.0))
           )::real as score
    from top_prelim tp
    join my_seeds s on s.media_id = tp.seed_id
    join eligible e on e.id = tp.pick_id
    join public.media mv on mv.id = tp.pick_id
    cross join lateral (
      select
        (case when s.svd is not null and mv.svd is not null
                   and coalesce(array_length(s.svd, 1), 0) > 0
                   and array_length(s.svd, 1) = array_length(mv.svd, 1)
              then least(1.0::real, greatest(0.0::real, public.cosine_svd(s.svd, mv.svd)))
              else null::real end) as svd_cos,
        (case when tp.same_medium and s.cf_vec is not null and mv.cf_vec is not null
                   and coalesce(array_length(s.cf_vec, 1), 0) > 0
                   and array_length(s.cf_vec, 1) = array_length(mv.cf_vec, 1)
              then least(1.0::real, greatest(0.0::real, public.cosine_svd(s.cf_vec, mv.cf_vec)))
              else null::real end) as cf_cos,
        (case when s.embedding is not null and mv.embedding is not null
              then least(1.0::real, greatest(0.0::real, ((1.0 - (s.embedding operator(extensions.<=>) mv.embedding))::real - 0.68::real) / 0.26::real))
              else null::real end) as n_sc
    ) svd_calc
    where tp.pre_rn <= 36
      and not (
        e.media_type = 'book' and s.media_type = 'book' and exists (
          select 1 from public.media_credits mc1
          join public.media_credits mc2 on mc2.person_id = mc1.person_id and mc2.role = 'author'
          where mc1.media_id = s.media_id and mc1.role = 'author' and mc2.media_id = e.id
        )
      )
  ),
  best_seed_per_pick as (
    select distinct on (ps.pick_id)
           ps.*
    from pair_scores ps
    where ps.direct_net >= 0.15
      and ps.score >= 0.28
      and (ps.seed_rich_cnt >= 2 or ps.n_score >= 0.48)
      and not (ps.pen_mis >= 0.16 and ps.t_score < 0.55)
      and not (ps.pen_mis >= 0.14 and ps.score < 0.40)
    order by ps.pick_id, ps.score desc
  ),
  -- Keep at most one pick per root franchise on a given seed so sequels/editions do not crowd slots.
  dedup_franchise_per_seed as (
    select b.*,
           row_number() over (
             partition by b.seed_id, b.pick_kind, b.pick_franchise
             order by b.score desc
           ) as fran_rn
    from best_seed_per_pick b
  ),
  capped_per_seed as (
    select b.*,
           row_number() over (
             partition by b.seed_id
             order by (b.direct_net >= 0.22 and b.score >= 0.35) desc, b.score desc
           ) as rn
    from dedup_franchise_per_seed b
    where b.fran_rn = 1
  ),
  top_per_seed as (
    select * from capped_per_seed where rn <= per_seed
  ),
  balanced_pool as (
    select t.*,
           row_number() over (partition by t.pick_kind order by t.rn asc, t.score desc) as kind_rn
    from top_per_seed t
  )
  select c.seed_id,
         c.seed_title,
         c.seed_kind,
         c.seed_cover,
         c.seed_rating,
         c.pick_id,
         c.pick_title,
         c.pick_kind,
         (select a.path from public.media_assets a
           where a.media_id = c.pick_id and a.asset_type = 'cover' and a.path not ilike '%nophoto%'
           order by a."position", a.id limit 1) as pick_cover,
         c.pick_year,
         c.pick_rating,
         least(99, greatest(18, round(55 + 44 * (1 - exp(-(greatest(c.score, 0.28) - 0.28) / 0.25)))::integer)) as match,
         case
           when coalesce(array_length(c.shared, 1), 0) >= 2
             then 'Shares ' || c.shared[1] || ' and ' || c.shared[2]
           when coalesce(array_length(c.shared, 1), 0) = 1
             then 'Grounded in ' || c.shared[1]
           else 'Matches your overall taste profile'
         end as reason,
         coalesce(c.shared, '{}'::text[]) as shared_themes,
         round(c.t_score::numeric, 3)::real as theme_score,
         round(c.u_score::numeric, 3)::real as taste_score,
         round(c.s_score::numeric, 3)::real as svd_score,
         round(c.n_score::numeric, 3)::real as neural_score,
         coalesce((
           select jsonb_object_agg(x.theme_name, round(x.acc::numeric, 2))
           from (
             select sv.theme_name, sv.acc
             from seed_vecs sv
             where sv.seed_id = c.seed_id
             order by sv.acc desc
             limit 6
           ) x
         ), '{}'::jsonb) as seed_themes,
         coalesce((
           select jsonb_object_agg(y.theme_name, round(y.acc::numeric, 2))
           from (
             select t.name as theme_name, mt.accuracy as acc
             from public.media_themes mt
             join public.themes t on t.id = mt.theme_id
             where mt.media_id = c.pick_id
             order by mt.accuracy desc
             limit 6
           ) y
         ), '{}'::jsonb) as pick_themes
  from balanced_pool c
  where media_filter <> 'all' or c.kind_rn <= greatest(4, ceil((want_seeds * per_seed)::real / 2.2)::int)
  order by c.seed_rating desc, c.seed_id, c.rn;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."discover_constellation_compute"(text, integer, integer) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."discover_constellation_compute"(text, integer, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."discover_constellation_compute"(text, integer, integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."discover_constellation_compute"(text, integer, integer) TO "service_role";
