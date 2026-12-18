"""
Local GPU LLM feel-card distillation (`gemma3:4b` via Ollama).

Generates a crisp 12-16 word experiential `feel_line` ("how it FEELS to play /
watch / read, not plot trivia") for every title in `ml/out/starter_*.json`,
saving incrementally to `ml/out/feel_cards.jsonl` so runs can pause and resume
cleanly without losing progress.

Usage:
  python ml/distill_feel.py --limit 1500
  python ml/distill_feel.py --all
"""

from __future__ import annotations

import argparse
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / 'ml' / 'out'
FEEL_FILE = OUT_DIR / 'feel_cards.jsonl'
OLLAMA_URL = 'http://127.0.0.1:11434/api/generate'
DEFAULT_MODEL = 'gemma3:4b'

# Tested user titles + iconic anchors prioritized first so quick runs immediately
# enrich the most visible titles across all 3 accounts before tail items.
PRIORITY_TITLES = {
    'dishonored', 'dishonored 2', 'what remains of edith finch', 'disco elysium: the final cut',
    'red dead redemption 2', 'overcooked!', 'overcooked! 2', 'octodad: dadliest catch',
    'the shawshank redemption', 'whiplash', 'memoir of a snail', "howl's moving castle",
    'the postman', 'braveheart', 'the last samurai', 'top gun', 'project hail mary',
    'red rising', 'the road', 'swan song', '1984', 'the old man and the sea',
    'brave new world', 'moby-dick or, the whale', 'station eleven', 'the handmaid\'s tale',
    'hitman 2: silent assassin', 'hitman: blood money', 'thief ii: the metal age',
    'heavy rain', 'blue prince', 'god of war iii: remastered', 'the lies of locke lamora',
}


def clean_feel_sentence(raw: str) -> str:
    line = ' '.join(raw.replace('\n', ' ').split()).strip().strip('"').strip("'")
    line = re.sub(r'^(feel sentence:|feeling:|tone:)\s*', '', line, flags=re.IGNORECASE)
    # Keep first sentence cleanly if the model started rambling.
    m = re.match(r'^(.+?[.!?])(?:\s+|$)', line)
    if m and len(m.group(1)) >= 24:
        line = m.group(1)
    return line[:220].strip()


def distill_one(item: dict, model: str) -> str:
    kind = item['media_type']
    verb = 'play' if kind == 'game' else 'watch' if kind == 'movie' else 'read'
    themes_str = ', '.join(list((item.get('themes') or {}).keys())[:6])
    genres_str = ', '.join((item.get('genres') or [])[:5])
    hint = str(item.get('semantic_hint') or '')[:180]
    text = str(item.get('summary') or item.get('description') or '')[:380]

    prompt = (
        f'In ONE crisp 12-16 word sentence, describe ONLY how it FEELS to {verb} this {kind} '
        f'(emotional tone, pacing, vibe, style — NO character names or plot summary).\n'
        f'Title: {item["title"]}\n'
        f'Genres: {genres_str}\n'
        f'Themes: {themes_str}\n'
        f'Cues: {hint}\n'
        f'Summary: {text}\n'
        f'Feel sentence:'
    )
    req = urllib.request.Request(
        OLLAMA_URL,
        data=json.dumps({
            'model': model,
            'prompt': prompt,
            'stream': False,
            'options': {'temperature': 0.1, 'num_predict': 38},
            'keep_alive': '10m',
        }).encode('utf-8'),
        headers={'Content-Type': 'application/json'},
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        body = json.loads(resp.read().decode('utf-8'))
    return clean_feel_sentence(str(body.get('response') or ''))


def load_queue() -> list[dict]:
    games = json.loads((OUT_DIR / 'starter_games.json').read_text(encoding='utf-8'))
    movies = json.loads((OUT_DIR / 'starter_movies.json').read_text(encoding='utf-8'))
    books = json.loads((OUT_DIR / 'starter_books.json').read_text(encoding='utf-8'))

    tagged: list[dict] = []
    for g in games:
        g = dict(g)
        g['media_type'] = 'game'
        g['key'] = f"igdb:{g['igdb_id']}"
        tagged.append(g)
    for m in movies:
        m = dict(m)
        m['media_type'] = 'movie'
        m['key'] = f"tmdb:{m['tmdb_id']}"
        tagged.append(m)
    for b in books:
        b = dict(b)
        b['media_type'] = 'book'
        b['key'] = f"bookgenome:{b['item_id']}"
        tagged.append(b)

    def sort_key(it: dict) -> tuple[int, int]:
        title_l = str(it.get('title') or '').lower()
        prio = 1 if any(p in title_l for p in PRIORITY_TITLES) else 0
        # Interleave media types evenly across popularity tiers
        cnt = int(it.get('rating_count') or 0)
        return (prio, cnt)

    tagged.sort(key=sort_key, reverse=True)
    # Balance games/movies/books by interleaving top slices so limit N covers all 3 media
    by_kind = {'game': [], 'movie': [], 'book': []}
    for it in tagged:
        by_kind[it['media_type']].append(it)

    merged: list[dict] = []
    max_len = max(len(v) for v in by_kind.values())
    for i in range(max_len):
        for k in ('game', 'movie', 'book'):
            if i < len(by_kind[k]):
                merged.append(by_kind[k][i])
    return merged


def upload_feel_batch(sb: object, items: list[dict]) -> int:
    if not items:
        return 0
    return int(sb.request('POST', '/rest/v1/rpc/dev_save_feel_batch', {'p_items': items}) or 0)


def load_supabase_queue(sb: object, limit: int) -> list[dict]:
    rows_out: list[dict] = []
    offset = 0
    page_size = 500
    while True:
        want = page_size if limit <= 0 else min(page_size, limit - len(rows_out))
        if want <= 0:
            break
        qs = urllib.parse.urlencode({
            'select': 'id,media_type,external_source,external_id,name,summary,semantic_hint,media_categories(categories(name)),media_themes(accuracy,themes(name))',
            'feel_line': 'is.null',
            'order': 'external_rating_count.desc.nullslast,id.asc',
            'offset': str(offset),
            'limit': str(want),
        })
        batch = sb.request('GET', f'/rest/v1/media?{qs}')
        if not isinstance(batch, list) or not batch:
            break
        for r in batch:
            themes_list = sorted(
                (
                    (float(t.get('accuracy') or 0.0), t['themes']['name'])
                    for t in (r.get('media_themes') or [])
                    if t.get('themes') and t['themes'].get('name') and float(t.get('accuracy') or 0.0) >= 0.25
                ),
                reverse=True,
            )
            genres = [
                c['categories']['name']
                for c in (r.get('media_categories') or [])
                if c.get('categories') and c['categories'].get('name')
            ]
            summary = str(r.get('summary') or '').strip()
            if len(summary) < 24 and not themes_list and not genres:
                continue
            rows_out.append({
                'db_id': int(r['id']),
                'key': f"{r.get('external_source') or 'db'}:{r.get('external_id') or r['id']}",
                'media_type': r['media_type'],
                'title': r.get('name') or '',
                'genres': genres,
                'themes': {name: acc for acc, name in themes_list[:8]},
                'semantic_hint': r.get('semantic_hint') or '',
                'summary': summary,
            })
        if len(batch) < want:
            break
        offset += len(batch)
    return rows_out


def main() -> None:
    parser = argparse.ArgumentParser(description='Distill feel cards via local Ollama.')
    parser.add_argument('--model', default=DEFAULT_MODEL)
    parser.add_argument('--limit', type=int, default=900, help='Max new items to process (0 = all)')
    parser.add_argument('--all', action='store_true', help='Process every missing item')
    parser.add_argument('--from-supabase', action='store_true', help='Fetch rows with NULL feel_line from Supabase and upload back')
    args = parser.parse_args()

    limit = 0 if args.all else args.limit
    seen: dict[str, str] = {}
    if FEEL_FILE.is_file():
        for raw in FEEL_FILE.read_text(encoding='utf-8').splitlines():
            if not raw.strip():
                continue
            try:
                rec = json.loads(raw)
                if rec.get('key') and rec.get('feel_line'):
                    seen[str(rec['key'])] = str(rec['feel_line'])
            except json.JSONDecodeError:
                pass

    if args.from_supabase:
        from sb_client import connect_dev_client
        sb = connect_dev_client()
        db_rows = load_supabase_queue(sb, limit)
        print(f'Supabase rows missing feel_line: {len(db_rows):,} (cached locally: {len(seen):,}) via {args.model}')
        if not db_rows:
            return
        OUT_DIR.mkdir(parents=True, exist_ok=True)
        t0 = time.time()
        pending_upload: list[dict] = []
        uploaded = 0
        distilled = 0
        with open(FEEL_FILE, 'a', encoding='utf-8') as out_f:
            for it in db_rows:
                cached = seen.get(it['key'])
                if cached:
                    line = cached
                else:
                    try:
                        line = distill_one(it, args.model)
                    except (urllib.error.URLError, TimeoutError, OSError) as exc:
                        print(f'  Ollama error on {it["key"]}: {exc}')
                        break
                    if len(line) < 12:
                        continue
                    seen[it['key']] = line
                    rec = {
                        'key': it['key'],
                        'media_type': it['media_type'],
                        'title': it['title'],
                        'feel_line': line,
                    }
                    out_f.write(json.dumps(rec, ensure_ascii=False) + '\n')
                    out_f.flush()
                    distilled += 1
                pending_upload.append({'id': it['db_id'], 'feel_line': line})
                if len(pending_upload) >= 25:
                    uploaded += upload_feel_batch(sb, pending_upload)
                    pending_upload.clear()
                    dt = time.time() - t0
                    print(f'  Uploaded {uploaded:,} / {len(db_rows):,} (distilled {distilled:,}, {dt:.1f}s)')
            if pending_upload:
                uploaded += upload_feel_batch(sb, pending_upload)
        print(f'Finished --from-supabase in {time.time() - t0:.1f}s: uploaded {uploaded:,} ({distilled:,} newly distilled). Run ml/backfill_embeddings.py next.')
        return

    queue = [it for it in load_queue() if it['key'] not in seen]
    todo = queue if limit <= 0 else queue[:limit]
    print(f'Feel cards already cached: {len(seen):,} | Remaining: {len(queue):,} | Running: {len(todo):,} via {args.model}')
    if not todo:
        return

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    done = 0
    with open(FEEL_FILE, 'a', encoding='utf-8') as out_f:
        for it in todo:
            try:
                line = distill_one(it, args.model)
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                print(f'  Ollama error on {it["key"]}: {exc}')
                break
            if len(line) < 12:
                continue
            rec = {
                'key': it['key'],
                'media_type': it['media_type'],
                'title': it['title'],
                'feel_line': line,
            }
            out_f.write(json.dumps(rec, ensure_ascii=False) + '\n')
            out_f.flush()
            done += 1
            if done % 50 == 0 or done == len(todo):
                dt = time.time() - t0
                rate = done / max(0.1, dt)
                eta = (len(todo) - done) / max(0.01, rate)
                print(f'  Distilled {done:,} / {len(todo):,} ({rate:.2f}/s, ETA {eta:.0f}s) | latest: {it["title"]} -> {line}')

    print(f'Finished {done:,} feel cards in {time.time() - t0:.1f}s -> {FEEL_FILE}')


if __name__ == '__main__':
    main()
