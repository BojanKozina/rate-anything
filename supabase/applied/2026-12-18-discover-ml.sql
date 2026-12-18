-- ============================================================================
-- RateAnything Cross-Media ML Recommender & Discover Constellation Migration
-- Date: 2026-12-18
--
-- Adds:
--   1. `themes.canonical` & `themes.idf` for IDF-weighted cross-media similarity.
--   2. `media.svd` (48-dim TruncatedSVD latent embedding from ML pipeline).
--   3. `recommendation_feedback` ("Not for me" negative signals & hide list).
--   4. `discover_cache` (global cooldown lock for live API discovery refills).
--   5. `cosine_svd`, upgraded `recommendations_for`, `discover_constellation`,
--      `dismiss_recommendation`, and `user_taste_dna`.
-- ============================================================================

create extension if not exists vector with schema extensions;

alter table public.themes
  add column if not exists canonical boolean not null default false,
  add column if not exists idf real not null default 1.0,
  add column if not exists axis text not null default 'plot';

alter table public.media
  add column if not exists svd real[],
  add column if not exists cf_vec real[],
  add column if not exists semantic_hint text,
  add column if not exists feel_line text,
  add column if not exists embedding extensions.vector(384);

create index if not exists media_embedding_hnsw_idx
  on public.media using hnsw (embedding extensions.vector_cosine_ops);

create index if not exists media_type_ext_rating_idx
  on public.media (media_type, external_rating desc nulls last);

create index if not exists media_themes_media_acc_idx
  on public.media_themes (media_id, accuracy desc);

create index if not exists media_themes_theme_media_idx
  on public.media_themes (theme_id, media_id) include (accuracy);

create index if not exists media_discover_filter_idx
  on public.media (id) include (media_type, external_rating_count);

-- Negative feedback ("Not for me"): excludes rejected picks and down-weights
-- poorly matched themes on subsequent recommendations.
create table if not exists public.recommendation_feedback (
  user_id    uuid        not null references public.profiles(id) on delete cascade,
  media_id   bigint      not null references public.media(id) on delete cascade,
  seed_id    bigint      references public.media(id) on delete set null,
  kind       text        not null default 'dismiss'
                         check (kind in ('dismiss', 'less_like_this')),
  created_at timestamptz not null default now(),
  constraint recommendation_feedback_pkey primary key (user_id, media_id)
);

alter table public.recommendation_feedback enable row level security;

drop policy if exists rec_feedback_own on public.recommendation_feedback;
create policy rec_feedback_own on public.recommendation_feedback
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, delete on table public.recommendation_feedback to authenticated, service_role;

-- Global cooldown ledger for quota-safe live pulls from IGDB / TMDB / Hardcover.
-- Edge functions access this strictly via service_role.
create table if not exists public.discover_cache (
  source         text        not null,
  theme_name     text        not null,
  last_pulled_at timestamptz not null default now(),
  pulled_count   integer     not null default 0,
  constraint discover_cache_pkey primary key (source, theme_name)
);

alter table public.discover_cache enable row level security;
grant all on table public.discover_cache to service_role;

-- Per-user snapshot cache so repeat opens, tab switches, and concurrent users
-- read cached constellation threads in ~2ms instead of recomputing on Nano.
create table if not exists public.discover_user_cache (
  user_id       uuid        not null references public.profiles(id) on delete cascade,
  media_filter  text        not null,
  want_seeds    integer     not null,
  per_seed      integer     not null,
  cache_version integer     not null default 7,
  shelf_sig     text        not null,
  rows_json     jsonb       not null,
  cached_at     timestamptz not null default now(),
  constraint discover_user_cache_pkey primary key (user_id, media_filter, want_seeds, per_seed)
);

create index if not exists media_themes_high_acc_idx
  on public.media_themes (theme_id, accuracy desc, media_id)
  where accuracy >= 0.35;

alter table public.discover_user_cache enable row level security;
drop policy if exists discover_user_cache_own on public.discover_user_cache;
create policy discover_user_cache_own on public.discover_user_cache
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
grant select, insert, update, delete on table public.discover_user_cache to authenticated, service_role;

-- Fast cosine similarity over 48-dim unit SVD vectors stored on `media.svd`.
create or replace function public.cosine_svd(a real[], b real[])
returns real
language sql
immutable
strict
parallel safe
set search_path to ''
as $$
  select coalesce((
    select (sum(x * y) / nullif(sqrt(sum(x * x)) * sqrt(sum(y * y)), 0))::real
    from unnest(a, b) as t(x, y)
  ), 0::real);
$$;

-- Helper so authenticated clients & Edge Functions can persist ML-scored themes cleanly.
drop function if exists public.save_media_ml(bigint, jsonb, real[]);
drop function if exists public.save_media_ml(bigint, jsonb, real[], real[], text);
drop function if exists public.save_media_ml(bigint, jsonb, real[], real[], text, real[], text);
create or replace function public.save_media_ml(
  p_media_id bigint,
  p_themes jsonb,
  p_svd real[] default null,
  p_embedding real[] default null,
  p_semantic_hint text default null,
  p_cf_vec real[] default null,
  p_feel_line text default null
)
returns void
language plpgsql
security definer
set search_path to 'public, extensions'
as $$
declare
  rec record;
  v_theme_id bigint;
begin
  update public.media
  set svd = coalesce(p_svd, svd),
      cf_vec = coalesce(p_cf_vec, cf_vec),
      embedding = coalesce(p_embedding::extensions.vector(384), embedding),
      semantic_hint = coalesce(nullif(p_semantic_hint, ''), semantic_hint),
      feel_line = coalesce(nullif(p_feel_line, ''), feel_line)
  where id = p_media_id;

  if p_themes is null or jsonb_typeof(p_themes) <> 'object' then
    return;
  end if;

  for rec in
    select key as theme_name, greatest(0.0, least(1.0, value::real)) as acc
    from jsonb_each_text(p_themes)
  loop
    insert into public.themes (name, canonical)
    values (rec.theme_name, true)
    on conflict (name) do update set canonical = true
    returning id into v_theme_id;

    insert into public.media_themes (media_id, theme_id, accuracy)
    values (p_media_id, v_theme_id, rec.acc)
    on conflict (media_id, theme_id) do update
      set accuracy = greatest(public.media_themes.accuracy, excluded.accuracy);
  end loop;
end;
$$;

revoke all on function public.save_media_ml(bigint, jsonb, real[], real[], text, real[], text) from public, anon;
grant execute on function public.save_media_ml(bigint, jsonb, real[], real[], text, real[], text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Upgraded "Because you liked..." RPC (same contract, IDF + SVD + negative signal)
-- ---------------------------------------------------------------------------
drop function if exists public.recommendations_for(bigint, text, integer);
create or replace function public.recommendations_for(
  seed_id bigint,
  media text default 'all',
  want integer default 3
)
returns table (
  media_id bigint,
  title text,
  kind public.media_type,
  cover text,
  match integer,
  reason text
)
language sql
stable
security definer
set search_path to ''
set statement_timeout = '25s'
as $function$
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
    select m.id, m.name, m.media_type, m.external_rating, m.external_rating_count
    from public.media m
    cross join seed_row sr
    where m.id <> seed_id
      and (media = 'all' or m.media_type::text = media)
      and (
        m.external_rating_count is null
        or (m.media_type = 'game' and m.external_rating_count >= 150)
        or (m.media_type = 'movie' and m.external_rating_count >= 250)
        or (m.media_type = 'book' and m.external_rating_count >= 120)
      )
      and (m.external_rating is null or m.external_rating >= 58)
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
      and not (
        m.media_type = sr.media_type and (
          (sr.series_id is not null and m.series_id = sr.series_id)
          or (sr.series_key is not null and sr.series_key = coalesce(nullif(lower(trim(m.series_name)), ''), nullif(lower(trim((regexp_match(m.name, '\(([^,()]+),\s*#\d+[^)]*\)$'))[1])), '')))
          or sr.root_title = trim(regexp_replace(regexp_replace(lower(trim(m.name)), '\s*\([^)]*\)\s*$', ''), '\s*(:.*|\s+\d+|\s+(ii|iii|iv|vi|vii|viii))$', ''))
        )
      )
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
           or (lt.media_type = m.media_type and lt.clean_title = regexp_replace(lower(trim(m.name)), '\s*\([^)]*\)\s*$', ''))
      )
      and not exists (
        select 1 from public.recommendation_feedback rf
        where rf.user_id = (select auth.uid()) and rf.media_id = m.id
      )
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
    join public.media_themes mt on mt.theme_id = st.theme_id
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
           coalesce(max(case when tw.name = 'Historical' then mt.accuracy else 0.0 end), 0.0)::real as hist_acc,
           coalesce(max(case when tw.name in ('Drama', 'Philosophical & Existential', 'Psychological', 'Redemption') then mt.accuracy else 0.0 end), 0.0)::real as drama_core_acc
    from cand_overlap co
    join public.media_themes mt on mt.media_id = co.media_id
    join theme_w tw on tw.id = mt.theme_id
    left join taste on taste.theme_id = mt.theme_id
    group by co.media_id
  ),
  prelim as (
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
          + (case when cn.coa_acc >= 0.72 and sn.coa_acc < 0.25 and (sn.dark_acc >= 0.60 or sn.war_acc >= 0.70)
                  then 0.12::real else 0.0::real end)
          + (case when sn.war_acc >= 0.70 and cn.war_acc < 0.25 and (cn.romance_acc >= 0.48 or cn.coa_acc >= 0.70)
                  then 0.10::real else 0.0::real end)
          + (case when co.same_medium and sn.action_acc >= 0.78 and (cn.action_acc < 0.45 or (sn.action_acc - cn.action_acc) >= 0.40)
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
    join public.media mv on mv.id = p.media_id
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
         e.name,
         e.media_type,
         (select a.path from public.media_assets a
           where a.media_id = e.id and a.asset_type = 'cover' and a.path not ilike '%nophoto%'
           order by a."position", a.id limit 1),
         least(99, greatest(12, round(s.score * 100)::integer)),
         coalesce(s.top_theme, 'Similar vibe')
  from scored s
  join eligible e on e.id = s.media_id
  where s.direct_net >= 0.22
    and s.score >= 0.35
    and ((select rich_cnt from seed_norm) >= 2 or coalesce(s.n_sc, 0.0) >= 0.48)
    and not (s.pen_mismatch >= 0.14 and s.score < 0.40)
  order by s.score desc, coalesce(e.external_rating_count, 0) desc
  limit want;
$function$;

-- ---------------------------------------------------------------------------
-- Discover Constellation RPC: fast two-stage + divergence guard + series block
-- ---------------------------------------------------------------------------
drop function if exists public.discover_constellation_compute(text, integer, integer);
create or replace function public.discover_constellation_compute(
  media_filter text default 'all',
  want_seeds integer default 6,
  per_seed integer default 2
)
returns table (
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
)
language sql
stable
security definer
set search_path to ''
set statement_timeout = '25s'
as $function$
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
    select mt.theme_id, count(*)::real as hits
    from public.recommendation_feedback rf
    join public.media_themes mt on mt.media_id = rf.media_id
    where rf.user_id = (select auth.uid()) and mt.accuracy >= 0.4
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
        limit (case when media_filter = 'all' then 240 else 750 end)
      ) agg
      join public.media m on m.id = agg.pick_id
      where (media_filter = 'all' or m.media_type::text = media_filter)
        and (
          m.external_rating_count is null
          or (m.media_type = 'game' and m.external_rating_count >= 150)
          or (m.media_type = 'movie' and m.external_rating_count >= 250)
          or (m.media_type = 'book' and m.external_rating_count >= 120)
        )
        and (m.external_rating is null or m.external_rating >= 58)
      order by agg.dot_st desc
      limit 55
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
           m.external_rating,
           m.external_rating_count,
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
    where (
        m.external_rating_count is null
        or (m.media_type = 'game' and m.external_rating_count >= 150)
        or (m.media_type = 'movie' and m.external_rating_count >= 250)
        or (m.media_type = 'book' and m.external_rating_count >= 120)
      )
      and (m.external_rating is null or m.external_rating >= 58)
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
          + (case when cn.coa_acc >= 0.72 and sn.coa_acc < 0.25 and (sn.dark_acc >= 0.60 or sn.war_acc >= 0.70)
                  then 0.12::real else 0.0::real end)
          + (case when sn.war_acc >= 0.70 and cn.war_acc < 0.25 and (cn.romance_acc >= 0.48 or cn.coa_acc >= 0.70)
                  then 0.10::real else 0.0::real end)
          -- Gameplay & fantasy/anime divergence (relative dominance gap so weak residual tags don't hide mismatch)
          + (case when sc.same_medium and sn.action_acc >= 0.78 and (cn.action_acc < 0.45 or (sn.action_acc - cn.action_acc) >= 0.40)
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
    where ps.direct_net >= 0.22
      and ps.score >= 0.35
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
             order by b.score desc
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
         least(99, greatest(18, round(c.score * 100)::integer)) as match,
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
  order by c.seed_id, c.rn;
$function$;

drop function if exists public.discover_constellation(text, integer, integer);
create or replace function public.discover_constellation(
  media_filter text default 'all',
  want_seeds integer default 6,
  per_seed integer default 2
)
returns table (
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
)
language plpgsql
volatile
security definer
set search_path to ''
set statement_timeout = '25s'
as $cache_fn$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_filter text := coalesce(nullif(trim(media_filter), ''), 'all');
  v_seeds integer := greatest(1, least(12, coalesce(want_seeds, 6)));
  v_per integer := greatest(1, least(6, coalesce(per_seed, 2)));
  v_ver constant integer := 7;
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
    select coalesce(jsonb_agg(to_jsonb(t) order by t.ord), '[]'::jsonb)
    into v_rows
    from (
      select row_number() over () as ord, x.*
      from public.discover_constellation_compute(v_filter, v_seeds, v_per) x
    ) t;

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
$cache_fn$;

-- ---------------------------------------------------------------------------
-- Discover 2D Latent SVD Map RPC: fast fetch of logged items + passed pick IDs
-- ---------------------------------------------------------------------------
drop function if exists public.discover_svd_map(text);
drop function if exists public.discover_svd_map(bigint[]);
create or replace function public.discover_svd_map(
  pick_ids bigint[] default '{}'::bigint[]
)
returns table (
  node_id bigint,
  title text,
  kind public.media_type,
  role text,
  cover text,
  rating numeric,
  svd real[]
)
language sql
stable
security definer
set search_path to ''
set statement_timeout = '25s'
as $function$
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

create or replace function public.dismiss_recommendation(
  target_media_id bigint,
  target_seed_id bigint default null,
  feedback_kind text default 'dismiss'
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  insert into public.recommendation_feedback (user_id, media_id, seed_id, kind)
  values ((select auth.uid()), target_media_id, target_seed_id, feedback_kind)
  on conflict (user_id, media_id) do update
    set seed_id = excluded.seed_id,
        kind = excluded.kind,
        created_at = now();

  delete from public.discover_user_cache
  where user_id = (select auth.uid());
end;
$$;

create or replace function public.user_taste_dna(limit_n integer default 8)
returns table (
  theme text,
  liking numeric,
  items integer,
  kinds text[]
)
language sql
stable
security definer
set search_path to ''
as $$
  select t.name as theme,
         round(avg(um.rating)::numeric, 2) as liking,
         count(distinct um.media_id)::integer as items,
         array_agg(distinct m.media_type::text order by m.media_type::text) as kinds
  from public.user_media um
  join public.media m on m.id = um.media_id
  join public.media_themes mt on mt.media_id = um.media_id
  join public.themes t on t.id = mt.theme_id
  where um.user_id = (select auth.uid())
    and (um.rating >= 3.5 or um.favourited)
    and mt.accuracy >= 0.35
  group by t.name, t.idf
  order by sum(mt.accuracy * coalesce(t.idf, 1.0) * (coalesce(um.rating, 4.5) - 2.5)) desc
  limit limit_n;
$$;

revoke all on function public.recommendations_for(bigint, text, integer) from public, anon;
revoke all on function public.discover_constellation_compute(text, integer, integer) from public, anon, authenticated;
revoke all on function public.discover_constellation(text, integer, integer) from public, anon;
revoke all on function public.discover_svd_map(bigint[]) from public, anon;
revoke all on function public.dismiss_recommendation(bigint, bigint, text) from public, anon;
revoke all on function public.user_taste_dna(integer) from public, anon;

grant execute on function public.recommendations_for(bigint, text, integer) to authenticated;
grant execute on function public.discover_constellation(text, integer, integer) to authenticated;
grant execute on function public.discover_svd_map(bigint[]) to authenticated;
grant execute on function public.dismiss_recommendation(bigint, bigint, text) to authenticated;
grant execute on function public.user_taste_dna(integer) to authenticated;

create or replace function public.dev_embedding_status()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  perform public.dev_guard();
  return (
    select jsonb_build_object(
      'total', count(*)::integer,
      'embedded', count(*) filter (where embedding is not null)::integer,
      'with_hint', count(*) filter (where semantic_hint is not null)::integer,
      'with_feel', count(*) filter (where feel_line is not null)::integer
    )
    from public.media
  );
end;
$$;

revoke all on function public.dev_embedding_status() from public, anon;
grant execute on function public.dev_embedding_status() to authenticated;

create or replace function public.dev_save_feel_batch(p_items jsonb)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_count integer;
begin
  perform public.dev_guard();
  with rows as (
    select
      (item->>'id')::bigint as id,
      nullif(trim(item->>'feel_line'), '') as feel_line
    from jsonb_array_elements(p_items) as item
  )
  update public.media m
  set feel_line = r.feel_line,
      embedding = null
  from rows r
  where m.id = r.id
    and r.feel_line is not null;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.dev_save_feel_batch(jsonb) from public, anon;
grant execute on function public.dev_save_feel_batch(jsonb) to authenticated;

create or replace function public.dev_save_embeddings_batch(p_items jsonb)
returns integer
language plpgsql
security definer
set search_path to 'public, extensions'
as $$
declare
  v_count integer;
begin
  perform public.dev_guard();
  with rows as (
    select
      (item->>'id')::bigint as id,
      array(select jsonb_array_elements_text(item->'embedding'))::real[]::extensions.vector(384) as emb
    from jsonb_array_elements(p_items) as item
  )
  update public.media m
  set embedding = r.emb
  from rows r
  where m.id = r.id;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.dev_save_embeddings_batch(jsonb) from public, anon;
grant execute on function public.dev_save_embeddings_batch(jsonb) to authenticated;

drop function if exists public.dev_upsert_catalog_batch(jsonb, jsonb);
drop function if exists public.dev_upsert_catalog_batch(jsonb, jsonb, jsonb);
create or replace function public.dev_upsert_catalog_batch(
  p_items jsonb,
  p_theme_idfs jsonb default null,
  p_theme_axes jsonb default null
)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  item jsonb;
  v_media_id bigint;
  v_cat_id bigint;
  v_theme_id bigint;
  t_rec record;
  g text;
  v_count integer := 0;
begin
  perform public.dev_guard();

  if p_theme_idfs is not null and jsonb_typeof(p_theme_idfs) = 'object' then
    for t_rec in select key as k, (value::real) as idf_val from jsonb_each_text(p_theme_idfs)
    loop
      insert into public.themes (name, canonical, idf, axis)
      values (t_rec.k, true, t_rec.idf_val, coalesce(nullif(p_theme_axes->>t_rec.k, ''), 'plot'))
      on conflict (name) do update
        set canonical = true,
            idf = excluded.idf,
            axis = excluded.axis;
    end loop;
  end if;

  for item in select * from jsonb_array_elements(p_items)
  loop
    insert into public.media (
      media_type, name, summary, release_date,
      external_source, external_id, external_rating, external_rating_count, semantic_hint, feel_line, svd, cf_vec
    )
    values (
      (item->>'media_type')::public.media_type,
      item->>'name',
      nullif(item->>'summary', ''),
      nullif(item->>'release_date', '')::date,
      item->>'external_source',
      item->>'external_id',
      (item->>'external_rating')::real,
      nullif(item->>'external_rating_count', '')::integer,
      nullif(item->>'semantic_hint', ''),
      nullif(item->>'feel_line', ''),
      array(select jsonb_array_elements_text(coalesce(item->'svd', '[]'::jsonb)))::real[],
      nullif(array(select jsonb_array_elements_text(coalesce(item->'cf_vec', '[]'::jsonb)))::real[], '{}'::real[])
    )
    on conflict (external_source, external_id) do update
      set name = excluded.name,
          summary = coalesce(excluded.summary, public.media.summary),
          release_date = coalesce(excluded.release_date, public.media.release_date),
          external_rating = coalesce(excluded.external_rating, public.media.external_rating),
          external_rating_count = coalesce(excluded.external_rating_count, public.media.external_rating_count),
          semantic_hint = coalesce(excluded.semantic_hint, public.media.semantic_hint),
          feel_line = coalesce(excluded.feel_line, public.media.feel_line),
          svd = excluded.svd,
          cf_vec = coalesce(excluded.cf_vec, public.media.cf_vec)
    returning id into v_media_id;

    if coalesce(item->>'cover', '') <> '' and (item->>'cover') not ilike '%nophoto%' then
      insert into public.media_assets (media_id, asset_type, path, position)
      select v_media_id, 'cover'::public.asset_type, item->>'cover', 0
      where not exists (
        select 1 from public.media_assets a
        where a.media_id = v_media_id and a.asset_type = 'cover'
      );
    end if;

    for g in select jsonb_array_elements_text(coalesce(item->'genres', '[]'::jsonb))
    loop
      insert into public.categories (media_type, name)
      values ((item->>'media_type')::public.media_type, g)
      on conflict (media_type, name) do nothing;

      select id into v_cat_id
      from public.categories
      where media_type = (item->>'media_type')::public.media_type and name = g;

      insert into public.media_categories (media_id, category_id)
      values (v_media_id, v_cat_id)
      on conflict (media_id, category_id) do nothing;
    end loop;

    delete from public.media_themes mt
    using public.themes t
    where mt.media_id = v_media_id
      and t.id = mt.theme_id
      and t.canonical = true;

    for t_rec in select key as k, (value::real) as v from jsonb_each_text(coalesce(item->'themes', '{}'::jsonb))
    loop
      select id into v_theme_id from public.themes where name = t_rec.k;
      if v_theme_id is null then
        insert into public.themes (name, canonical)
        values (t_rec.k, true)
        on conflict (name) do update set canonical = true
        returning id into v_theme_id;
      end if;

      insert into public.media_themes (media_id, theme_id, accuracy)
      values (v_media_id, v_theme_id, least(1.0::real, greatest(0.0::real, t_rec.v)))
      on conflict (media_id, theme_id) do update
        set accuracy = excluded.accuracy;
    end loop;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.dev_upsert_catalog_batch(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.dev_upsert_catalog_batch(jsonb, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Taste TV real-time tuner RPCs (per-seed theme dimensions + cross-media pool)
-- ---------------------------------------------------------------------------
drop function if exists public.taste_tv_pool(bigint, integer);
create or replace function public.taste_tv_pool(
  p_seed_id bigint,
  p_want_per_medium integer default 24
)
returns jsonb
language sql
stable
security definer
set search_path to ''
set statement_timeout = '15s'
as $tv_fn$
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
          m.external_rating_count is null
          or (m.media_type = 'game' and m.external_rating_count >= 150)
          or (m.media_type = 'movie' and m.external_rating_count >= 250)
          or (m.media_type = 'book' and m.external_rating_count >= 120)
        )
        and (m.external_rating is null or m.external_rating >= 58)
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
           m.external_rating,
           m.external_rating_count,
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
        m.external_rating_count is null
        or (m.media_type = 'game' and m.external_rating_count >= 150)
        or (m.media_type = 'movie' and m.external_rating_count >= 250)
        or (m.media_type = 'book' and m.external_rating_count >= 120)
      )
      and (m.external_rating is null or m.external_rating >= 58)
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
      and not (
        m.media_type = sr.media_type and (
          (sr.series_id is not null and m.series_id = sr.series_id)
          or (sr.series_key is not null and sr.series_key = coalesce(nullif(lower(trim(m.series_name)), ''), nullif(lower(trim((regexp_match(m.name, '\(([^,()]+),\s*#\d+[^)]*\)$'))[1])), '')))
          or sr.root_title = trim(regexp_replace(regexp_replace(lower(trim(m.name)), '\s*\([^)]*\)\s*$', ''), '\s*(:.*|\s+\d+|\s+(ii|iii|iv|vi|vii|viii))$', ''))
        )
      )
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
$tv_fn$;

drop function if exists public.search_taste_tv_seeds(text, integer);
create or replace function public.search_taste_tv_seeds(
  p_query text,
  p_limit integer default 8
)
returns table (
  id bigint,
  title text,
  kind public.media_type,
  year text,
  cover text
)
language sql
stable
security definer
set search_path to ''
as $tv_search$
  with q as (
    select nullif(trim(p_query), '') as txt
  )
  select m.id,
         m.name as title,
         m.media_type as kind,
         coalesce(to_char(m.release_date, 'YYYY'), '') as year,
         (select a.path from public.media_assets a
           where a.media_id = m.id and a.asset_type = 'cover' and a.path not ilike '%nophoto%'
           order by a."position", a.id limit 1) as cover
  from public.media m
  cross join q
  where q.txt is not null
    and m.name ilike ('%' || q.txt || '%')
    and exists (
      select 1 from public.media_themes mt
      where mt.media_id = m.id and mt.accuracy >= 0.25
    )
  order by (case when lower(m.name) = lower(q.txt) then 0 when lower(m.name) like lower(q.txt) || '%' then 1 else 2 end),
           coalesce(m.external_rating_count, 0) desc,
           m.id
  limit greatest(1, least(16, coalesce(p_limit, 8)));
$tv_search$;

revoke all on function public.taste_tv_pool(bigint, integer) from public, anon;
revoke all on function public.search_taste_tv_seeds(text, integer) from public, anon;
grant execute on function public.taste_tv_pool(bigint, integer) to authenticated;
grant execute on function public.search_taste_tv_seeds(text, integer) to authenticated;

drop function if exists public.fill_missing_media_info(bigint, text, date, real, integer);
create or replace function public.fill_missing_media_info(
  p_media_id bigint,
  p_summary text default null,
  p_release_date date default null,
  p_external_rating real default null,
  p_external_rating_count integer default null
)
returns void
language sql
security definer
set search_path to ''
as $$
  update public.media
  set summary = coalesce(nullif(summary, ''), nullif(trim(p_summary), '')),
      release_date = coalesce(release_date, p_release_date),
      external_rating = coalesce(external_rating, p_external_rating),
      external_rating_count = coalesce(external_rating_count, p_external_rating_count)
  where id = p_media_id
    and (
      nullif(summary, '') is null
      or release_date is null
      or external_rating is null
      or external_rating_count is null
    );
$$;

revoke all on function public.fill_missing_media_info(bigint, text, date, real, integer) from public, anon;
grant execute on function public.fill_missing_media_info(bigint, text, date, real, integer) to authenticated;
