CREATE OR REPLACE FUNCTION public.recommendations_for (
  seed_id bigint,
  media   text    DEFAULT 'all'::text,
  want    integer DEFAULT 3
)
  RETURNS TABLE (
    media_id bigint,
    title    text,
    kind     public.media_type,
    cover    text,
    match    integer,
    reason   text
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
  seed_row as (
    select m.id,
           m.media_type,
           m.svd,
           m.cf_vec,
           m.embedding,
           m.series_id,
           coalesce(
             nullif(lower(trim(m.series_name)), ''),
             nullif(lower(trim((regexp_match(m.name, '\(([^,()]+),\s*#\d+[^)]*\)$'))[1])), '')
           ) as series_key,
           trim(regexp_replace(regexp_replace(lower(trim(m.name)), '\s*\([^)]*\)\s*$', ''), '\s*(:.*|\s+\d+|\s+(ii|iii|iv|vi|vii|viii))$', '')) as root_title
    from public.media m
    where m.id = seed_id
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
  seed_themes as materialized (
    select mt.theme_id,
           mt.accuracy as acc,
           (mt.accuracy * tw.w_core)::real as wt,
           tw.name as theme_name,
           tw.axis,
           tw.is_tone
    from public.media_themes mt
    join theme_w tw on tw.id = mt.theme_id
    where mt.media_id = seed_id
  ),
  seed_norm as (
    select nullif(sqrt(sum(wt * wt)), 0)::real as n,
           nullif(sqrt(sum(case when axis = 'plot' then wt * wt else 0.0 end)), 0)::real as n_plot,
           nullif(sqrt(sum(case when axis = 'feel' then wt * wt else 0.0 end)), 0)::real as n_feel,
           nullif(sqrt(sum(case when axis = 'mechanic' then wt * wt else 0.0 end)), 0)::real as n_mech,
           count(*) filter (where acc >= 0.25) as rich_cnt,
           coalesce(sum(case when (is_tone or theme_name in ('Action & Adventure', 'Stealth')) and acc >= 0.78 then wt else 0.0 end), 0.0)::real as tone_mass,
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
    from seed_themes
  ),
  taste as materialized (
    select mt.theme_id,
           sum(
             mt.accuracy * tw.w_taste * (
               case
                 when um.status = 'gave_up' then -0.8
                 when um.rating is not null then (um.rating - 3.25) + case when um.favourited then 0.5 else 0.0 end
                 when um.favourited then 1.0
                 else 0.2
               end
             )
           )::real as pref
    from public.user_media um
    join public.media_themes mt on mt.media_id = um.media_id
    join theme_w tw on tw.id = mt.theme_id
    where um.user_id = (select auth.uid())
    group by mt.theme_id
  ),
  taste_norm as (
    select nullif(sqrt(sum(power(greatest(0.0, pref), 2))), 0)::real as n from taste
  ),
  eligible as materialized (
    select m.id, m.media_type, coalesce(m.source_rating, m.external_rating) as external_rating, coalesce(m.source_rating_count, m.external_rating_count) as external_rating_count
    from public.media m
    cross join seed_row sr
    join public.media_titles tk on tk.media_id = m.id
    where m.id <> seed_id
      and (media = 'all' or m.media_type::text = media)
      and (
        coalesce(m.source_rating_count, m.external_rating_count) is null
        or (m.media_type = 'game' and coalesce(m.source_rating_count, m.external_rating_count) >= 10)
        or (m.media_type = 'movie' and coalesce(m.source_rating_count, m.external_rating_count) >= 50)
        or (m.media_type = 'book' and coalesce(m.source_rating_count, m.external_rating_count) >= 10)
      )
      and (coalesce(m.source_rating, m.external_rating) is null or coalesce(m.source_rating, m.external_rating) >= 58)
      and not tk.later_part
      -- coalesce: a title with no series is "not the same series", not unknown (NOT unknown drops the row)
      and not coalesce((
        m.media_type = sr.media_type and (
          (sr.series_id is not null and m.series_id = sr.series_id)
          or (sr.series_key is not null and sr.series_key = tk.series_key)
          or sr.root_title = tk.root_title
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
           or (lt.media_type = m.media_type and lt.clean_title = tk.clean_title)
      )
      and not exists (
        select 1 from public.recommendation_feedback rf
        where rf.user_id = (select auth.uid()) and rf.media_id = m.id
      )
  ),
  seed_hits as materialized (
    select mt.media_id, mt.theme_id, mt.accuracy
    from public.media_themes mt
    where mt.theme_id = any (array(select theme_id from seed_themes))
  ),
  cand_overlap as (
    select mt.media_id,
           bool_and(e.media_type = (select media_type from seed_row)) as same_medium,
           bool_and(e.media_type = 'game') as pick_is_game,
           bool_and(e.media_type in ('game', 'movie')) as pick_is_screen,
           sum(st.wt * mt.accuracy * tw.w_core)::real as dot_st,
           coalesce(sum(case when st.axis = 'plot' then st.wt * mt.accuracy * tw.w_core else 0.0 end), 0.0)::real as dot_plot,
           coalesce(sum(case when st.axis = 'feel' then st.wt * mt.accuracy * tw.w_core else 0.0 end), 0.0)::real as dot_feel,
           coalesce(sum(case when st.axis = 'mechanic' then st.wt * mt.accuracy * tw.w_core else 0.0 end), 0.0)::real as dot_mech,
           (array_agg(st.theme_name order by st.wt * mt.accuracy desc))[1] as top_theme,
           count(*) filter (where st.acc >= 0.25 and mt.accuracy >= 0.25) as overlap_cnt,
           coalesce(sum(case when tw.is_tone and st.acc >= 0.15 and mt.accuracy >= 0.65 then mt.accuracy * tw.w_core else 0.0 end), 0.0)::real as matched_cand_tone,
           coalesce(sum(case when (tw.is_tone or tw.name in ('Action & Adventure', 'Stealth')) and st.acc >= 0.78 and mt.accuracy >= 0.15 then st.wt else 0.0 end), 0.0)::real as matched_seed_tone
    from seed_themes st
    join seed_hits mt on mt.theme_id = st.theme_id
    join theme_w tw on tw.id = st.theme_id
    join eligible e on e.id = mt.media_id
    group by mt.media_id
    having count(*) filter (where st.acc >= 0.25 and mt.accuracy >= 0.25) >= least(2, greatest(1, (select rich_cnt from seed_norm)::int))
    order by dot_st desc
    limit 90
  ),
  cand_norms as (
    select co.media_id,
           nullif(sqrt(sum(power(mt.accuracy * tw.w_core, 2))), 0)::real as n_core,
           nullif(sqrt(sum(case when tw.axis = 'plot' then power(mt.accuracy * tw.w_core, 2) else 0.0 end)), 0)::real as n_plot,
           nullif(sqrt(sum(case when tw.axis = 'feel' then power(mt.accuracy * tw.w_core, 2) else 0.0 end)), 0)::real as n_feel,
           nullif(sqrt(sum(case when tw.axis = 'mechanic' then power(mt.accuracy * tw.w_core, 2) else 0.0 end)), 0)::real as n_mech,
           nullif(sqrt(sum(power(mt.accuracy * tw.w_taste, 2))), 0)::real as n_taste,
           coalesce(sum(mt.accuracy * tw.w_taste * greatest(0.0, coalesce(taste.pref, 0.0))), 0.0)::real as dot_u,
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
    from cand_overlap co
    join public.media_themes mt on mt.media_id = co.media_id
    join theme_w tw on tw.id = mt.theme_id
    left join taste on taste.theme_id = mt.theme_id
    group by co.media_id
  ),
  prelim as materialized (
    select co.media_id,
           co.same_medium,
           co.top_theme,
           calc.t_sc,
           (calc.u_raw * least(1.0::real, greatest(0.0::real, (calc.t_sc - 0.25::real) / 0.45::real)) * greatest(0.25::real, 1.0::real - calc.pen_mismatch * 2.5::real))::real as u_eff,
           calc.pen_mismatch,
           (
             0.54 * calc.t_sc
             + 0.22 * (calc.u_raw * least(1.0::real, greatest(0.0::real, (calc.t_sc - 0.25::real) / 0.45::real)) * greatest(0.25::real, 1.0::real - calc.pen_mismatch * 2.5::real))
             - calc.pen_mismatch
           )::real as partial_score
    from cand_overlap co
    join cand_norms cn on cn.media_id = co.media_id
    cross join seed_norm sn
    cross join lateral (
      select
        least(1.0::real, greatest(0.0::real,
          (
            case
              when co.same_medium and sn.n_mech is not null and cn.n_mech is not null then
                0.42::real * coalesce(co.dot_plot / nullif(sn.n_plot * cn.n_plot, 0), co.dot_st / nullif(sn.n * cn.n_core, 0), 0.0)
                + 0.34::real * (case when sn.n_feel is not null and cn.n_feel is not null then coalesce(co.dot_feel / nullif(sn.n_feel * cn.n_feel, 0), 0.0) else coalesce(co.dot_st / nullif(sn.n * cn.n_core, 0), 0.0) * 0.65::real end)
                + 0.24::real * coalesce(co.dot_mech / nullif(sn.n_mech * cn.n_mech, 0), 0.0)
              else
                0.56::real * coalesce(co.dot_plot / nullif(sn.n_plot * cn.n_plot, 0), co.dot_st / nullif(sn.n * cn.n_core, 0), 0.0)
                + 0.44::real * (case when sn.n_feel is not null and cn.n_feel is not null then coalesce(co.dot_feel / nullif(sn.n_feel * cn.n_feel, 0), 0.0) else coalesce(co.dot_st / nullif(sn.n * cn.n_core, 0), 0.0) * 0.65::real end)
            end
          )
          * least(1.0::real, co.overlap_cnt::real / least(3.0::real, greatest(1.0::real, sn.rich_cnt::real)))
        )) as t_sc,
        least(1.0::real, greatest(0.0::real,
          coalesce(cn.dot_u / nullif(cn.n_taste * (select n from taste_norm), 0), 0.0)
        )) as u_raw,
        least(0.56::real,
          0.22::real * coalesce(greatest(0.0::real, cn.tone_mass - co.matched_cand_tone) / nullif(cn.n_core, 0), 0.0)
          + 0.16::real * coalesce(greatest(0.0::real, sn.tone_mass - co.matched_seed_tone) / nullif(sn.n, 0), 0.0)
          + (case when cn.romance_acc >= 0.45 and (cn.romance_acc - greatest(sn.romance_acc, 0.10::real)) >= 0.25
                  then least(0.24::real, (cn.romance_acc - greatest(sn.romance_acc, 0.10::real) - 0.18::real) * 0.45::real)
                  else 0.0::real end)
          + (case when cn.coa_acc >= 0.72 and sn.coa_acc < 0.25 and least(sn.whimsy_acc, sn.fantasy_acc) < 0.60 and (sn.dark_acc >= 0.60 or sn.war_acc >= 0.70)
                  then 0.12::real else 0.0::real end)
          + (case when sn.war_acc >= 0.70 and least(sn.whimsy_acc, sn.fantasy_acc) < 0.60 and cn.war_acc < 0.25 and (cn.romance_acc >= 0.48 or cn.coa_acc >= 0.70)
                  then 0.10::real else 0.0::real end)
          + (case when co.same_medium and sn.action_acc >= 0.78 and least(sn.stealth_acc, cn.stealth_acc) < 0.70 and (cn.action_acc < 0.45 or (sn.action_acc - cn.action_acc) >= 0.40)
                  then 0.18::real else 0.0::real end)
          + (case when co.pick_is_screen and cn.magic_acc >= 0.80 and (cn.magic_acc - sn.magic_acc) >= 0.40 and sn.fantasy_acc < 0.50
                  then 0.16::real else 0.0::real end)
          + (case when co.pick_is_screen and cn.fantasy_acc >= 0.85 and (sn.fantasy_acc < 0.45 or (sn.fantasy_acc <= 0.55 and sn.sci_fi_acc >= 0.50))
                  then 0.12::real else 0.0::real end)
          + (case when co.pick_is_game and cn.anime_acc >= 0.70 and sn.anime_acc < 0.35
                  then 0.14::real else 0.0::real end)
          + (case when sn.action_acc < 0.25 and sn.drama_core_acc >= 0.85 and cn.action_acc >= 0.85 and cn.drama_core_acc < 0.25
                  then 0.18::real else 0.0::real end)
          + (case when (sn.comedy_acc >= 0.80 or sn.cozy_acc >= 0.70) and sn.war_acc < 0.40 and sn.hist_acc < 0.15 and (cn.war_acc >= 0.75 or cn.hist_acc >= 0.80)
                  then 0.14::real else 0.0::real end)
        ) as pen_mismatch
    ) calc
    order by partial_score desc
    limit 40
  ),
  scored as (
    select p.media_id,
           p.top_theme,
           p.pen_mismatch,
           n_sc,
           (
             (
               case when n_sc is not null then 0.34::real else 0.0::real end * coalesce(n_sc, 0.0::real)
               + 0.36::real * p.t_sc
               + case when svd_cos is not null then 0.14::real else 0.0::real end * coalesce(svd_cos, 0.0::real)
               + case when cf_cos is not null then 0.12::real else 0.0::real end * coalesce(cf_cos, 0.0::real)
             ) / nullif(
               case when n_sc is not null then 0.34::real else 0.0::real end
               + 0.36::real
               + case when svd_cos is not null then 0.14::real else 0.0::real end
               + case when cf_cos is not null then 0.12::real else 0.0::real end,
               0.0::real
             ) - p.pen_mismatch
           )::real as direct_net,
           (
             (
               case when n_sc is not null then 0.34::real else 0.0::real end * coalesce(n_sc, 0.0::real)
               + 0.36::real * p.t_sc
               + case when svd_cos is not null then 0.14::real else 0.0::real end * coalesce(svd_cos, 0.0::real)
               + case when cf_cos is not null then 0.12::real else 0.0::real end * coalesce(cf_cos, 0.0::real)
               + 0.12::real * p.u_eff
             ) / nullif(
               case when n_sc is not null then 0.34::real else 0.0::real end
               + 0.36::real
               + case when svd_cos is not null then 0.14::real else 0.0::real end
               + case when cf_cos is not null then 0.12::real else 0.0::real end
               + 0.12::real,
               0.0::real
             )
             - p.pen_mismatch
             + 0.045::real * least(1.0::real, (ln(1.0 + greatest(0, coalesce(e.external_rating_count, 500))) / 9.2)::real)
             + greatest(-0.03::real, least(0.045::real, (coalesce(e.external_rating, 70.0) - 68.0) / 650.0))
           )::real as score
    from prelim p
    join eligible e on e.id = p.media_id
    cross join lateral (select x.svd, x.cf_vec, x.embedding from public.media x where x.id = p.media_id offset 0) mv
    cross join seed_row sr
    cross join lateral (
      select
        (case when sr.svd is not null and mv.svd is not null
                   and coalesce(array_length(sr.svd, 1), 0) > 0
                   and array_length(sr.svd, 1) = array_length(mv.svd, 1)
              then least(1.0::real, greatest(0.0::real, public.cosine_svd(sr.svd, mv.svd)))
              else null::real end) as svd_cos,
        (case when p.same_medium and sr.cf_vec is not null and mv.cf_vec is not null
                   and coalesce(array_length(sr.cf_vec, 1), 0) > 0
                   and array_length(sr.cf_vec, 1) = array_length(mv.cf_vec, 1)
              then least(1.0::real, greatest(0.0::real, public.cosine_svd(sr.cf_vec, mv.cf_vec)))
              else null::real end) as cf_cos,
        (case when sr.embedding is not null and mv.embedding is not null
              then least(1.0::real, greatest(0.0::real, ((1.0 - (sr.embedding operator(extensions.<=>) mv.embedding))::real - 0.68::real) / 0.26::real))
              else null::real end) as n_sc
    ) sim
  )
  select e.id,
         (select x.name from public.media x where x.id = e.id),
         e.media_type,
         (select a.path from public.media_assets a
           where a.media_id = e.id and a.asset_type = 'cover' and a.path not ilike '%nophoto%'
           order by a."position", a.id limit 1),
         least(99, greatest(18, round(55 + 44 * (1 - exp(-(greatest(s.score, 0.28) - 0.28) / 0.25)))::integer)),
         coalesce(s.top_theme, 'Similar vibe')
  from scored s
  join eligible e on e.id = s.media_id
  where s.direct_net >= 0.22
    and s.score >= 0.35
    and ((select rich_cnt from seed_norm) >= 2 or coalesce(s.n_sc, 0.0) >= 0.48)
    and not (s.pen_mismatch >= 0.14 and s.score < 0.40)
  order by s.score desc, coalesce(e.external_rating_count, 0) desc
  limit want;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."recommendations_for"(bigint, text, integer) FROM PUBLIC, "anon";

GRANT EXECUTE ON FUNCTION "public"."recommendations_for"(bigint, text, integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."recommendations_for"(bigint, text, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."recommendations_for"(bigint, text, integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."recommendations_for"(bigint, text, integer) TO "service_role";
