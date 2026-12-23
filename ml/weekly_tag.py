"""
Weekly local AI pass, run by hand through ml/weekly.cmd (never scheduled, so it can't
interrupt gaming). One Ollama model, one prompt per title:
  - a feel line for every title that has none
  - proper themes, from the canonical list, for search-added books, seeded/searched
    movies and every game (source tags are too broad or too thin: Project Hail Mary came
    out as "Space 50", seeded films all got "Action & Adventure", and half the games had
    5 or fewer IGDB-derived themes)
Each title is saved as soon as its batch finishes, so closing the window loses at most a
few titles; the next run picks up the rest.

Usage:
  python ml/weekly_tag.py                    # default model
  python ml/weekly_tag.py --model qwen3:8b
"""

from __future__ import annotations

import argparse
import getpass
import os
import json
import sys
import urllib.error
import urllib.parse
import urllib.request

from distill_feel import OLLAMA_URL, clean_feel_sentence
from sb_client import connect_dev_client

DEFAULT_MODEL = 'gemma3:12b'
BATCH = 5


def ask(model: str, row: dict, themes: list[str], want_themes: bool) -> dict:
    kind = row['media_type']
    verb = 'play' if kind == 'game' else 'watch' if kind == 'movie' else 'read'
    prompt = (
        f'You are tagging a {kind} for a recommendation app.\n'
        f'Title: {row["name"]}\n'
        # year and IGDB genres settle what a one-line summary can't: Doom 1993 vs 2016, RTS vs turn-based
        + (f'Released: {str(row["release_date"])[:4]}\n' if row.get('release_date') else '')
        + (f'Genres and tags: {row["semantic_hint"]}\n' if row.get('semantic_hint') else '')
        + f'Summary: {str(row.get("summary") or "")[:1200]}\n\n'
        'Reply with JSON only:\n'
        f'{{"feel_line": "<one 12-16 word sentence on how it FEELS to {verb}: tone, pacing, vibe; no names or plot>"'
        + (
            ', "themes": {"<theme>": <0.0-1.0 strength>, ...}}\n'
            'Pick 4 to 10 themes that truly fit, ONLY from this list, spelled exactly:\n'
            + ', '.join(themes)
            # the model kept stretching these three to cover any hero, any free play, any tactics
            + '\nRules: "Superheroes" only for actual superheroes (powers, costumes, hero teams), not any heroic lead. '
            '"Sandbox & Management" only when building, managing or running something is the core. '
            '"Tactical & Turn-Based" only when play is turn-based or pausable, never real-time shooters or RTS. '
            '"Psychological", "Philosophical & Existential" and "Politics & Power" only when the story is really about them. '
            # it wrote War & Military and stopped there on two thirds of the WWII titles
            'Add "World War II" as well as "War & Military" when it is set in that war, not when the war is only mentioned. '
            'Strength 0.5 or more means central; anything weaker will be dropped, so leave it out.'
            if want_themes
            else '}'
        )
    )
    req = urllib.request.Request(
        OLLAMA_URL,
        data=json.dumps({
            'model': model,
            'prompt': prompt,
            'format': 'json',
            'stream': False,
            'options': {'temperature': 0.1},
            'keep_alive': '5m',  # frees the GPU a few minutes after the run ends
        }).encode('utf-8'),
        headers={'Content-Type': 'application/json'},
    )
    with urllib.request.urlopen(req, timeout=300) as resp:
        out = json.loads(json.loads(resp.read().decode('utf-8')).get('response') or '{}')
    allowed = set(themes)
    picked = {}
    for name, val in (out.get('themes') or {}).items() if want_themes else []:
        try:
            if name in allowed and float(val) > 0:
                picked[name] = min(1.0, float(val))
        except (TypeError, ValueError):
            pass  # the model wrote a non-number: skip that theme
    return {'feel_line': clean_feel_sentence(str(out.get('feel_line') or '')), 'themes': keep_strong(picked)}


def keep_strong(picked: dict) -> dict:
    # in the first 358 games nearly every wrong theme came in under 0.5 (Superheroes 0.2 on
    # Super Mario Bros., Psychological 0.3 on NHL 96); keep at least 3 so thin titles still match
    ranked = sorted(picked.items(), key=lambda kv: kv[1], reverse=True)
    return dict(kv for i, kv in enumerate(ranked) if kv[1] >= 0.5 or i < 3)


def needs_themes(row: dict) -> bool:
    # imported books/movies have real-reader themes; search-added books, movies outside the
    # imported set (no fans vector) and all games carry weak source-tag themes
    if row['media_type'] == 'book':
        return row['external_source'] == 'hardcover' and not row['from_import']
    if row['media_type'] == 'game':
        return True
    return row['media_type'] == 'movie' and row['cf_vec'] is None


def main() -> None:
    parser = argparse.ArgumentParser(description='Weekly local AI tagging pass.')
    parser.add_argument('--model', default=DEFAULT_MODEL)
    args = parser.parse_args()

    try:
        urllib.request.urlopen(OLLAMA_URL.replace('/api/generate', '/api/tags'), timeout=5)
    except OSError:
        sys.exit('Ollama is not running. Start it (or run "ollama serve") and try again.')

    # asked once, kept in this process only, so the embedding step below doesn't ask again
    os.environ.setdefault('RA_EMAIL', input('RateAnything dev account email: ').strip())
    if 'RA_PASSWORD' not in os.environ:
        os.environ['RA_PASSWORD'] = getpass.getpass('Password: ')
    sb = connect_dev_client()

    def save(items: list[dict]) -> None:
        try:
            sb.request('POST', '/rest/v1/rpc/dev_save_ai_tags', {'p_items': items})
        except RuntimeError as err:
            if 'HTTP 401' not in str(err):
                raise
            # the login lasts an hour; an overnight run outlives it
            sb.sign_in(os.environ['RA_EMAIL'], os.environ['RA_PASSWORD'])
            sb.request('POST', '/rest/v1/rpc/dev_save_ai_tags', {'p_items': items})

    if sys.platform == 'win32':
        # keep Windows awake while this runs (ES_CONTINUOUS | ES_SYSTEM_REQUIRED); the screen
        # may still turn off, and normal sleep returns when the process ends
        import ctypes
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | 0x00000001)

    themes = [t['name'] for t in sb.request('GET', '/rest/v1/themes?select=name&canonical=eq.true&order=name')]
    qs = urllib.parse.urlencode({
        'select': 'id,media_type,external_source,from_import,name,summary,feel_line,cf_vec,release_date,semantic_hint',
        'ai_tagged_at': 'is.null',
        'or': '(feel_line.is.null,and(media_type.eq.book,external_source.eq.hardcover,from_import.is.false),and(media_type.eq.movie,cf_vec.is.null),media_type.eq.game)',
        'order': 'id',
    })
    # Supabase returns at most 1,000 rows a request: keep fetching until nothing is left,
    # or until a whole pass saves nothing (every remaining title keeps failing)
    while True:
        sb.sign_in(os.environ['RA_EMAIL'], os.environ['RA_PASSWORD'])
        queue = sb.request('GET', f'/rest/v1/media?{qs}') or []
        if not queue:
            break
        print(f'{len(queue)} titles to tag with {args.model}')
        if not tag_pass(args, queue, themes, save):
            break
    print('Tagging done. Refreshing meaning vectors...')
    sys.argv = [sys.argv[0]]  # backfill parses its own flags
    import backfill_embeddings
    backfill_embeddings.main()
    print('All done. You can close this window.')


def tag_pass(args: argparse.Namespace, queue: list[dict], themes: list[str], save) -> int:
    saved = 0
    batch: list[dict] = []
    for i, row in enumerate(queue, 1):
        try:
            got = ask(args.model, row, themes, needs_themes(row))
        except urllib.error.HTTPError as err:
            if err.code == 404:  # Ollama's answer when the model isn't installed
                sys.exit(f'Model {args.model} is not installed. Run: ollama pull {args.model}')
            print(f'  [{i}/{len(queue)}] {row["name"]}: skipped ({err})')
            continue
        except Exception as err:  # one bad title must not stop the run
            print(f'  [{i}/{len(queue)}] {row["name"]}: skipped ({err})')
            continue
        if needs_themes(row) and not got['themes']:
            print(f'  [{i}/{len(queue)}] {row["name"]}: no usable themes, left for next run')
            continue
        item = {'id': row['id'], 'feel_line': got['feel_line'] if not row.get('feel_line') else None}
        if got['themes']:
            item['themes'] = got['themes']
        batch.append(item)
        print(f'  [{i}/{len(queue)}] {row["name"]}: {", ".join(got["themes"]) or got["feel_line"]}')
        if len(batch) >= BATCH:
            save(batch)
            saved += len(batch)
            batch = []
    if batch:
        save(batch)
        saved += len(batch)
    return saved


if __name__ == '__main__':
    main()
