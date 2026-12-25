CREATE OR REPLACE FUNCTION public.apply_genre_themes (
  p_ids bigint[]
)
  RETURNS void
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  with g as (
    select m.id,
           array_agg(c.name) as genres,
           coalesce(m.semantic_hint, '') as hint,
           concat_ws(' ', m.name, m.semantic_hint, m.summary) as words
    from public.media m
    join public.media_categories mc on mc.media_id = m.id
    join public.categories c on c.id = mc.category_id
    where m.id = any (p_ids) and m.media_type = 'game'
    group by m.id
  ),
  wrong as (
    delete from public.media_themes mt
    using g, public.themes t
    where mt.media_id = g.id and t.id = mt.theme_id and (
      (t.name = 'Tactical & Turn-Based'
        and g.genres && array['Real Time Strategy (RTS)', 'Shooter']
        and not g.genres && array['Turn-based strategy (TBS)', 'Card & Board Game', 'Role-playing (RPG)']
        and g.hint !~* 'turn-based|roguelike|roguelite')
      or (t.name = 'Music & Rhythm'
        and not 'Music' = any (g.genres)
        and g.words !~* 'music|rhythm|danc')
      or (t.name = 'Historical'
        and g.genres && array['Sport', 'Racing']
        and not g.genres && array['Adventure', 'Shooter', 'Role-playing (RPG)'])
      or (t.name = 'Sports & Competition'
        and 'Fighting' = any (g.genres)
        and not g.genres && array['Sport', 'Racing']
        and g.hint !~* 'sport|wrestling|boxing')
    )
  )
  insert into public.media_themes (media_id, theme_id, accuracy)
  select g.id, t.id, 0.8
  from g
  join (values
    ('Shooter', 'Shooter'),
    ('Racing', 'Racing'),
    ('Fighting', 'Fighting'),
    ('Real Time Strategy (RTS)', 'Real-Time Strategy')
  ) as r(genre, theme) on r.genre = any (g.genres)
  join public.themes t on t.name = r.theme
  on conflict (media_id, theme_id) do update set accuracy = excluded.accuracy;
$function$;

REVOKE ALL ON FUNCTION "public"."apply_genre_themes"(bigint[]) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."apply_genre_themes"(bigint[]) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."apply_genre_themes"(bigint[]) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."apply_genre_themes"(bigint[]) TO "service_role";
