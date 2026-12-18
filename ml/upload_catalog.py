"""
Fast non-destructive bulk uploader for RateAnything's generated starter catalog
(`ml/out/starter_games.json`, `starter_movies.json`, `starter_books.json` +
`theme-model.json` IDF weights).

Upserts items cleanly without wiping existing user shelves, reviews, or
already-computed 384D embeddings. After running this, run `ml/backfill_embeddings.py`
to compute 384D `gte-small` embeddings for any newly added titles.

Usage:
  python ml/upload_catalog.py
"""

from __future__ import annotations

import json
import time

from sb_client import MODEL_PATH, OUT_DIR, build_catalog_rows, connect_dev_client

BATCH_SIZE = 100


def main() -> None:
    model = json.loads(MODEL_PATH.read_text(encoding='utf-8'))
    idf_map: dict[str, float] = model['idf']
    axes_map: dict[str, str] = model.get('axes', {})

    games = json.loads((OUT_DIR / 'starter_games.json').read_text(encoding='utf-8'))
    movies = json.loads((OUT_DIR / 'starter_movies.json').read_text(encoding='utf-8'))
    books = json.loads((OUT_DIR / 'starter_books.json').read_text(encoding='utf-8'))
    game_rows, movie_rows, book_rows = build_catalog_rows(games, movies, books)
    all_rows = game_rows + movie_rows + book_rows

    print(
        f'Prepared {len(all_rows):,} titles '
        f'({len(game_rows):,} games, {len(movie_rows):,} movies, {len(book_rows):,} books).'
    )

    sb = connect_dev_client()
    t0 = time.time()
    uploaded = 0

    for i in range(0, len(all_rows), BATCH_SIZE):
        chunk = all_rows[i:i + BATCH_SIZE]
        payload: dict[str, object] = {'p_items': chunk}
        if i == 0:
            payload['p_theme_idfs'] = idf_map
            if axes_map:
                payload['p_theme_axes'] = axes_map
        count = sb.request('POST', '/rest/v1/rpc/dev_upsert_catalog_batch', payload, timeout=90)
        uploaded += int(count or len(chunk))
        if uploaded % 1200 < BATCH_SIZE or uploaded >= len(all_rows):
            elapsed = time.time() - t0
            print(f'Uploaded {uploaded:,} / {len(all_rows):,} titles ({elapsed:.1f}s)...')

    status = sb.request('POST', '/rest/v1/rpc/dev_embedding_status', {})
    print(f'Done in {time.time() - t0:.1f}s! Catalog status: {status}')
    if isinstance(status, dict) and status.get('embedded', 0) < status.get('total', 0):
        print('Next: run backfill_embeddings.py to embed the newly added titles.')


if __name__ == '__main__':
    main()
