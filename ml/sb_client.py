"""
Shared stdlib-only Supabase REST/RPC client and normalized catalog row builders
for RateAnything's `ml/` CLI tools (`upload_catalog.py`, `backfill_embeddings.py`,
and `export_seed_sql.py`).
"""

from __future__ import annotations

import getpass
import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / 'ml' / 'out'
MODEL_PATH = ROOT / 'supabase' / 'functions' / '_shared' / 'theme-model.json'
ENV_FILE = ROOT / 'frontend' / '.env.local'


def load_env(path: Path) -> dict[str, str]:
    vals: dict[str, str] = {}
    if not path.is_file():
        return vals
    for raw in path.read_text(encoding='utf-8').splitlines():
        line = raw.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        k, v = line.split('=', 1)
        vals[k.strip()] = v.strip().strip('"').strip("'")
    return vals


class SupabaseClient:
    def __init__(self, url: str, anon_key: str) -> None:
        self.url = url.rstrip('/')
        self.anon_key = anon_key
        self.token: str | None = None

    def request(
        self,
        method: str,
        path: str,
        body: object | None = None,
        extra_headers: dict[str, str] | None = None,
        timeout: int = 90,
        retries: int = 3,
    ) -> object:
        headers = {
            'apikey': self.anon_key,
            'Content-Type': 'application/json',
        }
        if self.token:
            headers['Authorization'] = f'Bearer {self.token}'
        if extra_headers:
            headers.update(extra_headers)
        data = json.dumps(body).encode('utf-8') if body is not None else None

        for attempt in range(retries):
            req = urllib.request.Request(f'{self.url}{path}', data=data, headers=headers, method=method)
            try:
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    raw = resp.read().decode('utf-8')
                    return json.loads(raw) if raw else None
            except urllib.error.HTTPError as err:
                msg = err.read().decode('utf-8', errors='replace')
                # 57014 = statement timeout: a read is safe to repeat; uploads halve their batch instead
                slow_read = method == 'GET' and '57014' in msg
                if (slow_read or err.code in (429, 502, 503, 504)) and attempt + 1 < retries:
                    time.sleep(2 * (attempt + 1))
                    continue
                raise RuntimeError(f'HTTP {err.code} on {path}: {msg}') from err
            except (urllib.error.URLError, TimeoutError, OSError):
                if attempt + 1 < retries:
                    time.sleep(2 * (attempt + 1))
                    continue
                raise
        raise RuntimeError(f'Request failed after {retries} attempts on {path}')

    def sign_in(self, email: str, password: str) -> None:
        res = self.request(
            'POST',
            '/auth/v1/token?grant_type=password',
            {'email': email, 'password': password},
        )
        if not isinstance(res, dict) or 'access_token' not in res:
            raise RuntimeError('Sign-in succeeded without returning an access_token.')
        self.token = str(res['access_token'])


def connect_dev_client() -> SupabaseClient:
    env = load_env(ENV_FILE)
    url = os.environ.get('SUPABASE_URL') or env.get('VITE_SUPABASE_URL')
    key = (
        os.environ.get('SUPABASE_KEY')
        or env.get('VITE_SUPABASE_PUBLISHABLE_KEY')
        or env.get('VITE_SUPABASE_ANON_KEY')
    )
    if not url or not key:
        raise RuntimeError(f'Missing VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY in {ENV_FILE}')

    sb = SupabaseClient(url, key)
    email = os.environ.get('RA_EMAIL') or input('RateAnything dev account email: ').strip()
    password = os.environ.get('RA_PASSWORD') or getpass.getpass('Password: ')
    sb.sign_in(email, password)
    return sb


def clean_date(raw: object, year: object = None) -> str | None:
    if isinstance(raw, str):
        m = re.match(r'^(\d{4}-\d{2}-\d{2})', raw.strip())
        if m:
            y = int(m.group(1)[:4])
            if 1800 <= y <= 2100:
                return m.group(1)
    if isinstance(year, (int, float)) and not isinstance(year, bool):
        y = int(year)
        if 1800 <= y <= 2100:
            return f'{y:04d}-01-01'
    return None


def build_catalog_rows(
    games: list[dict], movies: list[dict], books: list[dict]
) -> tuple[list[dict], list[dict], list[dict]]:
    """Normalize starter JSON items into Postgres `public.media` batch rows."""
    game_rows = [
        {
            'media_type': 'game',
            'name': g['title'],
            'summary': g['summary'][:1200],
            'release_date': clean_date(g.get('release_date')),
            'external_source': 'igdb',
            'external_id': str(g['igdb_id']),
            'external_rating': g.get('rating'),
            'external_rating_count': g.get('rating_count'),
            'semantic_hint': g.get('semantic_hint', ''),
            'feel_line': g.get('feel_line', ''),
            'cover': g.get('cover'),
            'genres': g.get('genres', [])[:5],
            'themes': g.get('themes', {}),
            'svd': g.get('svd', []),
            'cf_vec': g.get('cf_vec', []),
        }
        for g in games
    ]
    movie_rows = [
        {
            'media_type': 'movie',
            'name': m['title'],
            'summary': '',
            'release_date': clean_date(None, m.get('year')),
            'external_source': 'tmdb',
            'external_id': str(m['tmdb_id']),
            'external_rating': m.get('rating_avg'),
            'external_rating_count': m.get('rating_count'),
            'semantic_hint': m.get('semantic_hint', ''),
            'feel_line': m.get('feel_line', ''),
            'cover': '',
            'genres': m.get('genres', [])[:5],
            'themes': m.get('themes', {}),
            'svd': m.get('svd', []),
            'cf_vec': m.get('cf_vec', []),
        }
        for m in movies
    ]
    book_rows = [
        {
            'media_type': 'book',
            'name': b['title'],
            'summary': (b.get('description') or '')[:1200],
            'release_date': clean_date(None, b.get('year')),
            'external_source': 'bookgenome',
            'external_id': str(b['item_id']),
            'external_rating': b.get('rating_avg'),
            'external_rating_count': b.get('rating_count'),
            'semantic_hint': b.get('semantic_hint', ''),
            'feel_line': b.get('feel_line', ''),
            'cover': '' if (b.get('cover') and 'nophoto' in b['cover'].lower()) else b.get('cover'),
            'genres': [],
            'themes': b.get('themes', {}),
            'svd': b.get('svd', []),
            'cf_vec': b.get('cf_vec', []),
        }
        for b in books
    ]
    return game_rows, movie_rows, book_rows
