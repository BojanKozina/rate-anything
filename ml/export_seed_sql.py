"""
Generate compact, SQL-Editor-ready PostgreSQL scripts to reset & seed RateAnything's
clean ML-scored starter catalog (`5,000` games, `5,000` movies, `4,000` books).

Uses dollar-quoted JSON (`jsonb_array_elements($SEED$...$SEED$::jsonb)`) so titles
with apostrophes, quotes, or Unicode load cleanly without escaping bugs.
"""

from __future__ import annotations

import json

from sb_client import MODEL_PATH as MODEL, OUT_DIR as OUT, build_catalog_rows

__all__ = ['dollar_quote', 'emit_media_chunk', 'write_chunked_sql', 'main']


def dollar_quote(text: str, tag: str = 'SEED') -> str:
    """Guarantee a safe PostgreSQL dollar-quote delimiter."""
    while f'${tag}$' in text:
        tag += 'X'
    return f'${tag}${text}${tag}$'


def emit_media_chunk(rows: list[dict], title: str) -> str:
    # One row per line keeps line lengths ~1 KB (avoiding SQL Editor / clipboard truncation
    # on giant single lines), and escaping '$' and ';' as JSON Unicode escapes guarantees no
    # raw delimiter ever appears inside nested dollar-quoted PL/pgSQL blocks.
    lines = [
        json.dumps(r, ensure_ascii=False, separators=(',', ':'))
        .replace('$', r'\u0024')
        .replace(';', r'\u003b')
        for r in rows
    ]
    payload = '[\n' + ',\n'.join(lines) + '\n]'
    dq = dollar_quote(payload, 'CATALOG')
    return f"""-- {title} ({len(rows)} items)
do $batch$
declare
  item jsonb;
  v_media_id bigint;
  v_cat_id bigint;
  v_theme_id bigint;
  t_rec record;
  g text;
begin
  for item in select * from jsonb_array_elements({dq}::jsonb)
  loop
    insert into public.media (
      media_type, name, summary, release_date,
      external_source, external_id, external_rating, external_rating_count, semantic_hint, svd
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
      array(select jsonb_array_elements_text(item->'svd'))::real[]
    )
    on conflict (external_source, external_id) do update
      set name = excluded.name,
          summary = coalesce(excluded.summary, public.media.summary),
          release_date = coalesce(excluded.release_date, public.media.release_date),
          external_rating = coalesce(excluded.external_rating, public.media.external_rating),
          external_rating_count = coalesce(excluded.external_rating_count, public.media.external_rating_count),
          semantic_hint = coalesce(excluded.semantic_hint, public.media.semantic_hint),
          svd = excluded.svd
    returning id into v_media_id;

    if coalesce(item->>'cover', '') <> '' then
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

    for t_rec in select key as k, (value::real) as v from jsonb_each_text(coalesce(item->'themes', '{{}}'::jsonb))
    loop
      insert into public.themes (name, canonical)
      values (t_rec.k, true)
      on conflict (name) do update set canonical = true
      returning id into v_theme_id;

      insert into public.media_themes (media_id, theme_id, accuracy)
      values (v_media_id, v_theme_id, least(1.0::real, greatest(0.0::real, t_rec.v)))
      on conflict (media_id, theme_id) do update
        set accuracy = excluded.accuracy;
    end loop;
  end loop;
end
$batch$;
"""


def write_chunked_sql(
    prefix: str, rows: list[dict], title: str, chunk_size: int = 320
) -> None:
    """Split large catalogs into <=500KB scripts for Supabase SQL Editor."""
    for old in OUT.glob(f'{prefix}*.sql'):
        old.unlink()
    parts = [rows[i : i + chunk_size] for i in range(0, len(rows), chunk_size)]
    total = len(parts)
    for idx, part in enumerate(parts, start=1):
        suffix = '' if total == 1 else f'-part{idx}of{total}'
        path = OUT / f'{prefix}{suffix}.sql'
        path.write_text(
            emit_media_chunk(part, f'{title} (part {idx}/{total})'),
            encoding='utf-8',
        )


def main() -> None:
    model = json.loads(MODEL.read_text(encoding='utf-8'))
    idf_map: dict[str, float] = model['idf']

    # 1. Clean reset + canonical themes with ML-computed IDF
    theme_rows = json.dumps(
        [{'name': k, 'idf': v} for k, v in idf_map.items()],
        ensure_ascii=False,
        separators=(',', ':'),
    )
    reset_sql = f"""-- ============================================================================
-- Step 1: Clean Reset of Catalog & Demo Activity + Seed Canonical Theme IDFs
-- Preserves auth.users, public.profiles, public.follows, devs, and app_settings.
-- ============================================================================
truncate table
  public.profile_favourites,
  public.user_media,
  public.reviews,
  public.media_assets,
  public.media_credits,
  public.media_categories,
  public.media_themes,
  public.series_books,
  public.media,
  public.categories,
  public.themes,
  public.people
restart identity cascade;

do $cleanup$
begin
  if to_regclass('public.notifications') is not null then
    execute 'truncate table public.notifications restart identity cascade';
  end if;
  if to_regclass('public.notification_seen') is not null then
    execute 'truncate table public.notification_seen restart identity cascade';
  end if;
  if to_regclass('public.recommendation_feedback') is not null then
    execute 'truncate table public.recommendation_feedback restart identity cascade';
  end if;
  if to_regclass('public.discover_cache') is not null then
    execute 'truncate table public.discover_cache restart identity cascade';
  end if;
end
$cleanup$;

do $themes$
declare
  t jsonb;
begin
  for t in select * from jsonb_array_elements({dollar_quote(theme_rows, 'THEMES')}::jsonb)
  loop
    insert into public.themes (name, canonical, idf)
    values (t->>'name', true, (t->>'idf')::real)
    on conflict (name) do update
      set canonical = true,
          idf = excluded.idf;
  end loop;
end
$themes$;
"""
    (OUT / 'seed-01-reset-themes.sql').write_text(reset_sql, encoding='utf-8')

    games = json.loads((OUT / 'starter_games.json').read_text(encoding='utf-8'))
    movies = json.loads((OUT / 'starter_movies.json').read_text(encoding='utf-8'))
    books = json.loads((OUT / 'starter_books.json').read_text(encoding='utf-8'))
    game_rows, movie_rows, book_rows = build_catalog_rows(games, movies, books)

    write_chunked_sql('seed-02-games', game_rows, 'Starter IGDB Games Catalog', chunk_size=240)
    write_chunked_sql('seed-03-movies', movie_rows, 'Starter MovieLens / TMDB Movies Catalog', chunk_size=300)
    write_chunked_sql('seed-04-books', book_rows, 'Starter Book Genome Catalog', chunk_size=165)

    # Non-destructive patch scripts for live databases: clean placeholders + stamp
    # external_rating_count, semantic_hint, and 64D joint SVD (without touching user shelves).
    for old in OUT.glob('seed-05-patch*.sql'):
        old.unlink()
    hint_rows = [
        {'s': 'igdb', 'i': str(g['igdb_id']), 'c': g.get('rating_count'), 'h': g.get('semantic_hint', ''), 'v': g.get('svd', [])}
        for g in games
    ] + [
        {'s': 'tmdb', 'i': str(m['tmdb_id']), 'c': m.get('rating_count'), 'h': m.get('semantic_hint', ''), 'v': m.get('svd', [])}
        for m in movies
    ] + [
        {'s': 'bookgenome', 'i': str(b['item_id']), 'c': b.get('rating_count'), 'h': b.get('semantic_hint', ''), 'v': b.get('svd', [])}
        for b in books
    ]
    h_parts = [hint_rows[k : k + 350] for k in range(0, len(hint_rows), 350)]
    for idx, part in enumerate(h_parts, start=1):
        p_lines = [
            json.dumps(r, ensure_ascii=False, separators=(',', ':')).replace('$', r'\u0024').replace(';', r'\u003b')
            for r in part
        ]
        p_payload = '[\n' + ',\n'.join(p_lines) + '\n]'
        header = (
            "delete from public.media_assets where asset_type = 'cover' and path ilike '%nophoto%';\n"
            "update public.media set external_rating_count = 25 where external_source = 'igdb' and external_rating_count is null;\n\n"
            if idx == 1 else ''
        )
        p_sql = f"""-- Non-destructive ML v2 metadata + 64D SVD patch (part {idx}/{len(h_parts)})
{header}do $patch$
declare
  rec jsonb;
begin
  for rec in select * from jsonb_array_elements({dollar_quote(p_payload, 'PATCH')}::jsonb)
  loop
    update public.media
    set external_rating_count = coalesce((rec->>'c')::integer, external_rating_count),
        semantic_hint = coalesce(nullif(rec->>'h', ''), semantic_hint),
        svd = array(select jsonb_array_elements_text(rec->'v'))::real[]
    where external_source = rec->>'s'
      and external_id = rec->>'i';
  end loop;
end
$patch$;
"""
        (OUT / f'seed-05-patch-part{idx}of{len(h_parts)}.sql').write_text(p_sql, encoding='utf-8')

    for p in sorted(OUT.glob('seed-*.sql')):
        print(f'{p.name}: {p.stat().st_size / 1024:.1f} KB')


if __name__ == '__main__':
    main()
