create or replace function public.recommendations_for (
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
  as $function$
    with seed_themes as (
      select mt.theme_id, mt.accuracy
      from public.media_themes mt
      where mt.media_id = seed_id
    ),
    -- how much the user likes each theme, from what they have already rated
    taste as (
      select mt.theme_id, avg(um.rating) as liking
      from public.user_media um
      join public.media_themes mt on mt.media_id = um.media_id
      where um.user_id = auth.uid() and um.rating is not null
      group by mt.theme_id
    ),
    scored as (
      select mt.media_id,
             sum(st.accuracy * mt.accuracy * coalesce(taste.liking, 3.0) / 5.0) as score,
             -- the strongest shared theme becomes the one-line reason
             (array_agg(t.name order by st.accuracy * mt.accuracy desc))[1] as top_theme
      from seed_themes st
      join public.media_themes mt on mt.theme_id = st.theme_id
      join public.themes t on t.id = st.theme_id
      -- left, not inner: a theme the user has never rated anything in still counts
      -- towards the match, it just scores at the neutral 3.0 above
      left join taste on taste.theme_id = st.theme_id
      where mt.media_id <> seed_id
      group by mt.media_id
    )
    select m.id,
           m.name,
           m.media_type,
           (select a.path from public.media_assets a
             where a.media_id = m.id and a.asset_type = 'cover'
             order by a."position", a.id limit 1),
           -- scaled against the best match in this set, so the top card reads near 100
           least(100, greatest(1,
             (100.0 * scored.score / nullif(max(scored.score) over (), 0))::integer)),
           scored.top_theme
    from scored
    join public.media m on m.id = scored.media_id
    where scored.score > 0
      and (media = 'all' or m.media_type::text = media)
      -- anything already on a shelf is not a recommendation, whatever its status
      and not exists (select 1 from public.user_media um
                       where um.user_id = auth.uid() and um.media_id = m.id)
    order by scored.score desc
    limit want;
  $function$;

revoke all on function public.recommendations_for(bigint, text, integer) from public, anon;
grant execute on function public.recommendations_for(bigint, text, integer) to authenticated;
