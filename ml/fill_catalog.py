"""
Fills what the bulk imports left out: covers, descriptions, dates, genres, credits, book
series, trailers, screenshots and the providers' own scores, plus bigger book covers.

    python ml/fill_catalog.py            trial: shows about 50 titles, saves nothing
    python ml/fill_catalog.py --save     the real run; safe to stop and start again

Needs supabase/db-2026-12-22-fill-catalog-2.sql for --save. Titles and themes are never
changed. Anything whose title or year disagrees with the source is skipped and listed in
ml/out/fill_review.csv.
"""

from __future__ import annotations

import argparse
import csv
import getpass
import json
import os
import random
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from sb_client import OUT_DIR, ROOT, connect_dev_client

REVIEW = OUT_DIR / 'fill_review.csv'
ARTICLES = r'the|a|an|la|le|les|el|il|lo|der|die|das'
BOOK_SOURCES = os.environ.get('ML_SOURCES_DIR', r'C:\Users\bojan\Documents\ML Seminarski\Sources')
# When this script learned genres, trailers and books: titles checked before it get one more look.
CUTOFF = '2026-12-22T19:30:00Z'
# Media ids whose title or year differs from the source, checked by hand: the same thing.
APPROVED = {
    97, 567, 1031, 1244, 6287, 6629, 7990, 17626, 17696,
    9291, 10351, 10547, 10768, 10809, 10876, 22134, 22582, 22657, 22704, 22754, 22804, 22850,
    23052, 23127, 23148, 23278, 23440, 23728,
}
# Hardcover genres are typed by readers in any language, so only these are kept.
GENRES = {g.casefold(): g for g in (
    'Action', 'Adventure', 'Art', 'Biography', 'Business', "Children's", 'Christian', 'Classics',
    'Contemporary', 'Contemporary Romance', 'Cooking', 'Crime', 'Dark Fantasy', 'Dark Romance', 'Drama',
    'Dystopian', 'Economics', 'Epic Fantasy', 'Erotica', 'Essays', 'Fairy Tales', 'Family', 'Fantasy',
    'Friendship', 'Gothic', 'Graphic Novels', 'Health', 'High Fantasy', 'Historical Fiction',
    'Historical Romance', 'History', 'Horror', 'Humor', 'LGBTQ', 'Literary Fiction', 'Magical Realism',
    'Manga', 'Memoir', 'Middle Grade', 'Music', 'Mystery', 'Mythology', 'Nature', 'New Adult', 'Nonfiction',
    'Paranormal', 'Paranormal Romance', 'Philosophy', 'Poetry', 'Politics', 'Psychology', 'Religion',
    'Romance', 'Romantasy', 'Science', 'Science Fiction', 'Self-Help', 'Short Stories', 'Space Opera',
    'Spirituality', 'Sports', 'Steampunk', 'Suspense', 'Technology', 'Thriller', 'Travel', 'True Crime',
    'Urban Fantasy', 'War', 'Western', "Women's Fiction", 'Young Adult',
)} | {
    'sci-fi': 'Science Fiction', 'dystopia': 'Dystopian', 'humour': 'Humor', 'humorous': 'Humor', 'comedy': 'Humor',
    'lgbtq+': 'LGBTQ', 'lgbt': 'LGBTQ', 'classic literature': 'Classics', 'biography & autobiography': 'Biography',
    'autobiography': 'Memoir', 'young adult fiction': 'Young Adult', 'young-adult': 'Young Adult',
    'juvenile fiction': "Children's", 'childrens': "Children's", 'gothic horror': 'Horror', 'historical': 'Historical Fiction',
    'non-fiction': 'Nonfiction', 'action & adventure': 'Adventure', 'comics & graphic novels': 'Graphic Novels',
}
SMALL_COVER = re.compile(r'(gr-assets\.com/books/\d+)[ms]/')


# --- matching -----------------------------------------------------------------


def norm(text: str) -> str:
    text = unicodedata.normalize('NFKD', text.replace('&', ' and ')).casefold()
    text = ''.join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r'\b0+(?=\d)', '', text)  # Vol. 07 is Vol. 7
    text = re.sub(rf"^(?:{ARTICLES}) |^l'", '', text.strip())
    return re.sub(r'[\W_]+', '', text)


def our_names(name: str) -> set[str]:
    """MovieLens writes 'Blue Angel, The (Blaue Engel, Der)' and 'Seven (a.k.a. Se7en)'."""
    parts = [re.sub(r'\([^)]*\)', ' ', name), *re.findall(r'\(([^)]*)\)', name), name]
    out = set()
    for part in parts:
        part = re.sub(r'^\s*a\.?k\.?a\.?\s+', '', part.strip(), flags=re.I)
        out.add(norm(re.sub(rf",\s*(?:{ARTICLES}|l')$", '', part, flags=re.I)))
    return out - {''}


def problem(name: str, our_date: str | None, their_names: list[str], their_date: str | None) -> str | None:
    """Why this must not be saved, or None when title and year both agree."""
    if not our_names(name) & {norm(n) for n in their_names if n}:
        return f'title there is "{their_names[0]}"'
    if our_date and their_date and abs(int(our_date[:4]) - int(their_date[:4])) > 1:
        return f'year here {our_date[:4]}, there {their_date[:4]}'
    return None


def same_book(ours: str, theirs: str) -> bool:
    """Either side may leave the subtitle off, but two different subtitles are two books."""
    a, b = our_names(re.sub(r'\([^)]*#[^)]*\)', '', ours)), our_names(theirs)
    short_a, short_b = our_names(ours.split(':')[0]), our_names(theirs.split(':')[0])
    return bool(a & b or a & short_b or b & short_a)


def same_author(ours: list[str], theirs: list[str]) -> bool:
    def key(name: str) -> tuple[str, str]:
        words = re.sub(r'\b(?:jr|sr)\b\.?', '', name, flags=re.I).split()
        return (norm(words[0])[:1], norm(words[-1])) if words else ('', '')

    return bool({key(n) for n in ours} & {key(n) for n in theirs} - {('', '')})


def believable_date(ours: str | None, theirs: str, born: list[int]) -> str | None:
    """Hardcover dates The Year of Magical Thinking to 1859, before its author was born. An
    earlier year than ours is taken only when the author was alive and grown by then."""
    if not re.fullmatch(r'[12]\d{3}-\d\d-\d\d', theirs):
        return None
    year = int(theirs[:4])
    if born and year < min(born) + 15:
        return None
    if ours and year < int(ours[:4]) and not born:
        return None
    return theirs


def extras(shots: list[str], trailers: list[tuple[str, str | None]]) -> list[dict]:
    out = [{'kind': 'screenshot', 'path': p, 'position': i} for i, p in enumerate(shots[:6])]
    return out + [
        {'kind': 'trailer', 'path': f'https://www.youtube.com/watch?v={key}', 'name': name, 'position': i}
        for i, (key, name) in enumerate(trailers[:2])
    ]


# --- sources ------------------------------------------------------------------


def fetch(req: urllib.request.Request) -> object:
    """JSON, or None for a 404."""
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=30) as res:
                return json.load(res)
        except urllib.error.HTTPError as err:
            if err.code == 404:
                return None
            if err.code not in (429, 500, 502, 503, 504) or attempt == 4:
                raise
            time.sleep(int(err.headers.get('Retry-After') or 2 * (attempt + 1)))
        except (urllib.error.URLError, TimeoutError, OSError):
            if attempt == 4:
                raise
            time.sleep(2 * (attempt + 1))
    return None


def read_movie(row: dict, token: str) -> tuple[dict | None, str | None]:
    m = fetch(urllib.request.Request(
        f'https://api.themoviedb.org/3/movie/{int(row["external_id"])}?language=en-US'
        '&append_to_response=credits,alternative_titles,videos,images&include_image_language=en,null',
        headers={'Authorization': f'Bearer {token}', 'Accept': 'application/json'},
    ))
    if not m:
        return None, 'not on TMDB any more'
    date = m.get('release_date') or None
    names = [m.get('title') or '', m.get('original_title') or '']
    names += [t.get('title') or '' for t in (m.get('alternative_titles') or {}).get('titles', [])]
    if row['id'] not in APPROVED and (why := problem(row['name'], row['release_date'], names, date)):
        return None, why

    crew = (m.get('credits') or {}).get('crew', [])
    cast = sorted((m.get('credits') or {}).get('cast', []), key=lambda c: c.get('order', 999))[:20]
    made = [(c['name'], 'director') for c in crew if c.get('job') == 'Director'][:4]
    made += [(c['name'], 'studio') for c in m.get('production_companies') or []][:3]
    credits = [{'name': n, 'role': r, 'position': i} for i, (n, r) in enumerate(made)]
    credits += [
        {'name': c['name'], 'role': 'cast', 'position': i, 'character_name': c.get('character') or None,
         'photo': c.get('profile_path')}
        for i, c in enumerate(cast)
    ]
    # same order as the tmdb-search function: the official trailer first
    trailers = sorted(
        (v for v in (m.get('videos') or {}).get('results', [])
         if v.get('site') == 'YouTube' and v.get('type') in ('Trailer', 'Teaser')),
        key=lambda v: (v['type'] != 'Trailer', not v.get('official'),
                       'official trailer' not in (v.get('name') or '').lower(), v.get('published_at') or ''),
    )
    shots = [b['file_path'] for b in (m.get('images') or {}).get('backdrops', [])] or [m.get('backdrop_path')]
    votes = m.get('vote_count') or 0
    return {
        'id': row['id'], 'checked': True,
        'summary': (m.get('overview') or '').strip(),
        'release_date': date,
        'rating': round(m['vote_average'] * 10, 1) if votes else None,
        'rating_count': votes,
        'cover': f'https://image.tmdb.org/t/p/w780{m["poster_path"]}' if m.get('poster_path') else '',
        'credits': [c for c in credits if c['name'].strip()],
        'genres': [g['name'] for g in m.get('genres') or []],
        'extras': extras([f'https://image.tmdb.org/t/p/w1280{p}' for p in shots if p],
                         [(v['key'], v.get('name')) for v in trailers]),
    }, None


def igdb_headers() -> dict[str, str]:
    text = (ROOT / 'igdb_credentials.txt').read_text(encoding='utf-8-sig')
    keys = dict(re.findall(r'^(IGDB_CLIENT_ID|IGDB_CLIENT_SECRET)\s*=\s*(\S+)', text, re.M))
    body = urllib.parse.urlencode({
        'client_id': keys['IGDB_CLIENT_ID'], 'client_secret': keys['IGDB_CLIENT_SECRET'],
        'grant_type': 'client_credentials',
    }).encode()
    token = fetch(urllib.request.Request('https://id.twitch.tv/oauth2/token', data=body))
    return {'Client-ID': keys['IGDB_CLIENT_ID'], 'Authorization': f'Bearer {token["access_token"]}'}


def read_games(rows: list[dict], headers: dict[str, str]) -> list[tuple[dict | None, str | None]]:
    """Up to 500 games in one request."""
    ids = ','.join(str(int(r['external_id'])) for r in rows)
    body = (
        'fields name, first_release_date, total_rating, total_rating_count, alternative_names.name,'
        ' release_dates.y, genres.name, videos.video_id, videos.name,'
        ' screenshots.image_id, screenshots.width, screenshots.height,'
        ' artworks.image_id, artworks.width, artworks.height, involved_companies.company.name, involved_companies.developer,'
        f' involved_companies.publisher; where id = ({ids}); limit 500;'
    )
    found = fetch(urllib.request.Request('https://api.igdb.com/v4/games', data=body.encode(), headers=headers))
    time.sleep(0.3)  # IGDB allows four requests a second
    by_id = {str(g['id']): g for g in found or []}

    def shots(g: dict, kind: str, size: str) -> list[str]:
        # same shape rule as the igdb-search function: drops portraits, squares and banners
        return [
            f'https://images.igdb.com/igdb/image/upload/t_{size}/{x["image_id"]}.webp'
            for x in g.get(kind, [])
            if x.get('width', 0) >= 640 and x.get('height') and 1.25 <= x['width'] / x['height'] <= 1.9
        ]

    out: list[tuple[dict | None, str | None]] = []
    for row in rows:
        g = by_id.get(row['external_id'])
        if not g:
            out.append((None, 'not on IGDB any more'))
            continue
        names = [g['name'], *(a.get('name', '') for a in g.get('alternative_names', []))]
        stamp = g.get('first_release_date')
        date = time.strftime('%Y-%m-%d', time.gmtime(stamp)) if stamp and stamp > 0 else None
        # a port or early access year is still this game
        years = {str(d['y']) for d in g.get('release_dates', []) if d.get('y')}
        known = bool(row['release_date']) and row['release_date'][:4] in years
        if row['id'] not in APPROVED and (why := problem(row['name'], None if known else row['release_date'], names, date)):
            out.append((None, why))
            continue
        firms = [c for c in g.get('involved_companies', []) if (c.get('company') or {}).get('name')]
        made = [(c['company']['name'], 'developer') for c in firms if c.get('developer')][:4]
        made += [(c['company']['name'], 'publisher') for c in firms if c.get('publisher')][:3]
        votes = g.get('total_rating_count') or 0
        out.append(({
            'id': row['id'], 'checked': True, 'release_date': date,
            'rating': round(g['total_rating'], 1) if votes else None, 'rating_count': votes,
            'credits': [{'name': n, 'role': r, 'position': i} for i, (n, r) in enumerate(made)],
            'genres': [x['name'] for x in g.get('genres', [])],
            'extras': extras(shots(g, 'screenshots', 'screenshot_big') + shots(g, 'artworks', '1080p'),
                             [(v['video_id'], v.get('name')) for v in g.get('videos', []) if v.get('video_id')]),
        }, None))
    return out


def hardcover(token: str, query: str, **variables: object) -> dict:
    body = fetch(urllib.request.Request(
        'https://api.hardcover.app/v1/graphql',
        data=json.dumps({'query': query, 'variables': variables}).encode(),
        headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json', 'User-Agent': 'catalog-fill'},
    ))
    time.sleep(1.1)  # Hardcover allows sixty requests a minute
    if not body or body.get('errors') or not body.get('data'):
        raise RuntimeError(f'Hardcover refused the question: {json.dumps((body or {}).get("errors"))[:500]}')
    return body['data']


MAPPINGS = """query M($ids: [String!]!) {
  book_mappings(where: {external_id: {_in: $ids}}, limit: 1000) { external_id book_id platform { name } }
}"""
BOOKS = """query B($ids: [Int!]!) {
  books(where: {id: {_in: $ids}}) {
    id title description release_date rating ratings_count cached_tags
    image { url }
    contributions(limit: 10) { contribution author { name born_year } }
    default_physical_edition { publisher { name } }
    featured_book_series { position series { id name books_count primary_books_count } }
  }
}"""
STRIPS = """query S($ids: [Int!]!, $offset: Int!) {
  book_series(where: {series_id: {_in: $ids}, compilation: {_eq: false}},
              order_by: [{series_id: asc}, {position: asc}, {id: asc}], limit: 100, offset: $offset) {
    series_id position book { id title users_count image { url } }
  }
}"""


def imported_books() -> dict[str, tuple[str | None, list[str]]]:
    """Book Genome id -> its Goodreads id and authors, from the file the catalogue came from."""
    out = {}
    with open(os.path.join(BOOK_SOURCES, 'book_dataset', 'raw', 'metadata.json'), encoding='utf-8') as f:
        for line in f:
            b = json.loads(line)
            goodreads = re.search(r'/show/(\d+)', b.get('url') or '')
            names = [' '.join(n.split()) for n in (b.get('authors') or '').split(',')]
            out[str(b['item_id'])] = (goodreads and goodreads[1], list(dict.fromkeys(n for n in names if n)))
    return out


def in_groups(items: list, size: int) -> list[list]:
    return [items[i:i + size] for i in range(0, len(items), size)]


def book_item(row: dict, b: dict, known: list[str]) -> dict:
    """`known` are the imported authors: who wrote it comes from them, the spelling from Hardcover."""
    listed = [(' '.join(c['author']['name'].split()), (c.get('contribution') or 'author').lower())
              for c in b.get('contributions') or [] if (c.get('author') or {}).get('name')]
    authors = [next((n for n, _ in listed if same_author([k], [n])), k) for k in known]
    authors = authors or [n for n, role in listed if role in ('author', 'writer')]
    publisher = ((b.get('default_physical_edition') or {}).get('publisher') or {}).get('name')
    made = [(n, 'author') for n in dict.fromkeys(authors)][:4] + ([(publisher, 'publisher')] if publisher else [])
    tags = (b.get('cached_tags') or {}).get('Genre') if isinstance(b.get('cached_tags'), dict) else None
    genres = [t if isinstance(t, str) else (t or {}).get('tag') for t in tags or []]
    featured = b.get('featured_book_series') or {}
    # without a number it is a publisher's line or a box set, not a series to read in order
    series = (featured.get('series') or {}) if featured.get('position') is not None else {}
    born = [c['author']['born_year'] for c in b.get('contributions') or []
            if (c.get('author') or {}).get('born_year') and (c.get('contribution') or 'author').lower() == 'author']
    votes = b.get('ratings_count') or 0
    return {
        'id': row['id'], 'checked': True,
        'summary': (b.get('description') or '').strip(),
        'release_date': believable_date(row['release_date'], b.get('release_date') or '', born),
        'rating': round(float(b['rating']) * 20, 1) if b.get('rating') and votes else None,
        'rating_count': votes,
        'cover': (b.get('image') or {}).get('url') or '',
        'credits': [{'name': n, 'role': r, 'position': i} for i, (n, r) in enumerate(made)],
        'genres': list(dict.fromkeys(GENRES[g.casefold()] for g in genres if g and g.casefold() in GENRES))[:6],
        'series_id': series.get('id'), 'series_name': series.get('name'),
        'series_position': featured.get('position') if series else None,
        'series_count': series.get('primary_books_count') or series.get('books_count'),
    }


def read_books(rows: list[dict], token: str, imported: dict, strips_done: set[int]) -> list[tuple[dict | None, str | None]]:
    """A book with a reason AND an item is saved with its imported authors only."""
    goodreads = {r['id']: imported.get(r['external_id'], (None, []))[0] for r in rows if r['external_source'] == 'bookgenome'}
    choices: dict[str, set[int]] = {}
    for ids in in_groups(sorted({g for g in goodreads.values() if g}), 50):
        for m in hardcover(token, MAPPINGS, ids=ids)['book_mappings']:
            if ((m.get('platform') or {}).get('name') or '').lower() == 'goodreads' and m.get('book_id'):
                choices.setdefault(m['external_id'], set()).add(m['book_id'])
    wanted = {i for c in choices.values() for i in c}
    wanted |= {int(r['external_id']) for r in rows if r['external_source'] == 'hardcover'}
    books = {b['id']: b for ids in in_groups(sorted(wanted), 50) for b in hardcover(token, BOOKS, ids=ids)['books']}

    out: list[tuple[dict | None, str | None]] = []
    for row in rows:
        if row['external_source'] == 'hardcover':
            b = books.get(int(row['external_id']))
            if not b:
                out.append((None, 'not on Hardcover any more'))
            elif not same_book(row['name'], b.get('title') or ''):
                out.append((None, f'title there is "{b.get("title")}"'))
            else:
                out.append((book_item(row, b, []), None))
            continue
        authors = imported.get(row['external_id'], (None, []))[1]
        found = [books[i] for i in choices.get(goodreads[row['id']] or '', ()) if i in books]
        good = [
            b for b in found
            # the Goodreads id is exact, so a full title settles it (Dostoevsky, Dostoyevsky);
            # a title that only matches without its subtitle needs the author to agree too
            if our_names(re.sub(r'\([^)]*#[^)]*\)', '', row['name'])) & our_names(b.get('title') or '')
            or same_book(row['name'], b.get('title') or '')
            and same_author(authors, [(c.get('author') or {}).get('name') or '' for c in b.get('contributions') or []])
        ]
        if good:
            out.append((book_item(row, max(good, key=lambda b: b.get('ratings_count') or 0), authors), None))
            continue
        why = f'Hardcover has "{found[0].get("title")}" for it' if found else 'not found on Hardcover'
        credits = [{'name': n, 'role': 'author', 'position': i} for i, n in enumerate(authors[:4])]
        blank = {'release_date': None, 'rating': None, 'rating_count': None, 'cover': '', 'summary': ''}
        out.append(({'id': row['id'], 'checked': True, **blank, 'credits': credits}, f'{why}, saved the author only'))

    carrier = {}
    for item, _ in out:
        if item and item.get('series_id') and item['series_id'] not in strips_done:
            carrier.setdefault(item['series_id'], item)
    for ids in in_groups(sorted(carrier), 10):
        entries: list[dict] = []
        while True:
            page = hardcover(token, STRIPS, ids=ids, offset=len(entries))['book_series']
            entries += page
            if len(page) < 100:
                break
        # one book per whole-number position, the edition most people have: primaryBooks in series.ts
        best: dict[tuple[int, int], dict] = {}
        for e in entries:
            if not e.get('book') or e.get('position') is None or float(e['position']) % 1:
                continue
            spot = (e['series_id'], int(float(e['position'])))
            if spot not in best or (e['book'].get('users_count') or 0) > (best[spot]['book'].get('users_count') or 0):
                best[spot] = e
        for (series_id, position), e in best.items():
            carrier[series_id].setdefault('strip', []).append({
                'series_id': series_id, 'external_id': str(e['book']['id']), 'title': e['book'].get('title') or 'Untitled',
                'cover': (e['book'].get('image') or {}).get('url'), 'position': position,
            })
        strips_done.update(ids)
    return out


def image_size(url: str) -> int:
    """Bytes, or 0 when the address holds no picture."""
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}, method='HEAD')
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20) as res:
                ok = res.headers.get('Content-Type', '').startswith('image/')
                return int(res.headers.get('Content-Length') or 0) if ok else 0
        except urllib.error.HTTPError as err:
            if err.code in (403, 404, 410):
                return 0
        except (urllib.error.URLError, TimeoutError, OSError):
            pass
        time.sleep(1 + attempt)
    return 0


def read_cover(row: dict) -> tuple[dict | None, str | None]:
    big = SMALL_COVER.sub(r'\1l/', row['path'])
    if image_size(big) <= image_size(row['path']):
        return None, 'no bigger cover'
    return {'id': row['media_id'], 'asset_id': row['id'], 'small_cover': row['path'], 'big_cover': big}, None


# --- database -----------------------------------------------------------------


def read_all(sb, table: str, params: dict[str, str]) -> list[dict]:
    rows: list[dict] = []
    last = 0
    while True:
        qs = urllib.parse.urlencode({**params, 'id': f'gt.{last}', 'order': 'id.asc', 'limit': '500'})
        page = sb.request('GET', f'/rest/v1/{table}?{qs}')
        if not page:
            return rows
        rows += page
        last = page[-1]['id']


def save(sb, items: list[dict]) -> int:
    """Saves a batch, halving it on a statement timeout. Returns how many rows went in."""
    if not items:
        return 0
    for _ in range(2):
        try:
            return len(sb.request('POST', '/rest/v1/rpc/dev_fill_titles', {'p_items': items}) or [])
        except RuntimeError as err:
            if 'HTTP 401' in str(err):
                sb.sign_in(os.environ['RA_EMAIL'], os.environ['RA_PASSWORD'])  # a login lasts an hour
                continue
            if '57014' in str(err) and len(items) > 1:
                mid = len(items) // 2
                return save(sb, items[:mid]) + save(sb, items[mid:])
            raise
    raise RuntimeError('Signed in again but the save was still refused.')


# --- run ----------------------------------------------------------------------


def show(row: dict, item: dict | None, why: str | None) -> str:
    name = row.get('name') or row.get('path')
    if not item:
        return f'  SKIP  {name}: {why}'
    elif 'big_cover' in item:
        return f'  OK    {item["big_cover"]}'
    else:
        by = ', '.join(c['name'] for c in item['credits'] if c['role'] in ('director', 'developer', 'author')) or 'nobody listed'
        score = f'{item["rating"]:.0f}/100 from {item["rating_count"]:,}' if item['rating'] is not None else 'no score'
        extra = '' if 'cover' not in item else f', cover {"yes" if item["cover"] else "NO"}, text {"yes" if item["summary"] else "NO"}'
        kinds = [x['kind'] for x in item.get('extras', [])]
        if kinds:
            extra += f', {kinds.count("screenshot")} screenshots, {kinds.count("trailer")} trailers'
        if item.get('series_name'):
            extra += f', #{item["series_position"]} in {item["series_name"]}'
        was = row['release_date']
        if was and item['release_date'] and was[:4] != item['release_date'][:4]:
            extra += f', YEAR HERE {was[:4]}'
        return (f'  {"PART" if why else "OK  "}  {name}: {item["release_date"]}, by {by}, {score}{extra},'
                f' {"/".join(item.get("genres", [])) or "no genres"}{f" ({why})" if why else ""}')


def main() -> None:
    parser = argparse.ArgumentParser(description='Fill missing covers, details and scores.')
    parser.add_argument('--save', action='store_true', help='Write to the live database. Without it nothing is saved.')
    parser.add_argument('--only', choices=['books', 'movies', 'games', 'covers'], help='Do one part.')
    parser.add_argument('--sample', type=int, default=17, help='How many titles of each kind the trial looks at.')
    args = parser.parse_args()
    sys.stdout.reconfigure(errors='replace')
    parts = [args.only] if args.only else ['books', 'games', 'covers', 'movies']

    def key(env: str, label: str) -> str:
        return (os.environ.get(env) or getpass.getpass(f'{label} (hidden): ')).strip().removeprefix('Bearer ')

    token = key('TMDB_TOKEN', 'TMDB API Read Access Token') if 'movies' in parts else ''
    hc_token = key('HARDCOVER_TOKEN', 'Hardcover API token') if 'books' in parts else ''
    imported = imported_books() if 'books' in parts else {}
    strips_done: set[int] = set()
    os.environ.setdefault('RA_EMAIL', '')
    if not os.environ['RA_EMAIL']:
        os.environ['RA_EMAIL'] = input('RateAnything dev account email: ').strip()
    if not os.environ.get('RA_PASSWORD'):
        os.environ['RA_PASSWORD'] = getpass.getpass('Password: ')
    sb = connect_dev_client()
    print('SAVING to the live database.' if args.save else 'TRIAL: nothing will be saved.')

    review: list[list[str]] = []
    trial: list[str] = []
    with ThreadPoolExecutor(8) as pool:
        for part in parts:
            if part == 'covers':
                rows = read_all(sb, 'media_assets', {'select': 'id,media_id,path', 'asset_type': 'eq.cover', 'path': 'like.*gr-assets.com/books/*'})
                rows = [r for r in rows if SMALL_COVER.search(r['path'])]
            else:
                source = {'movies': 'eq.tmdb', 'games': 'eq.igdb', 'books': 'in.(hardcover,bookgenome)'}[part]
                want = {'select': 'id,name,release_date,external_id,external_source', 'external_source': source}
                if args.save:
                    # what makes a second run continue
                    want['or'] = f'(source_checked_at.is.null,source_checked_at.lt.{CUTOFF})'
                rows = read_all(sb, 'media', want)
            print(f'\n{part}: {len(rows)} to do')
            if not args.save:
                rows = random.sample(rows, min(args.sample, len(rows)))
            headers = igdb_headers() if part == 'games' and rows else {}

            saved = skipped = 0
            t0 = time.time()
            for start in range(0, len(rows), 200):
                chunk = rows[start:start + 200]
                if part == 'games':
                    got = read_games(chunk, headers)
                elif part == 'books':
                    got = read_books(chunk, hc_token, imported, strips_done)
                elif part == 'movies':
                    got = list(pool.map(lambda r: read_movie(r, token), chunk))
                else:
                    got = list(pool.map(read_cover, chunk))
                for row, (item, why) in zip(chunk, got):
                    skipped += not item
                    if why:
                        review.append([part, str(row.get('media_id', row['id'])), row.get('name') or row['path'], why])
                    if not args.save:
                        trial.append(show(row, item, why))
                        print(trial[-1])
                if args.save:
                    items = [i for i, _ in got if i]
                    for i in range(0, len(items), 25):
                        saved += save(sb, items[i:i + 25])
                    print(f'  {start + len(chunk)}/{len(rows)}  saved {saved}, skipped {skipped}  ({time.time() - t0:.0f}s)')
            busy = len(rows) - saved - skipped
            if args.save and busy:
                print(f'  {busy} were in use by the tagger. Run this again to pick them up.')

    OUT_DIR.mkdir(exist_ok=True)
    with open(REVIEW, 'w', newline='', encoding='utf-8-sig') as f:
        csv.writer(f).writerows([['part', 'media id', 'title', 'why it was skipped'], *review])
    if trial:
        (OUT_DIR / 'fill_trial.txt').write_text('\n'.join(trial), encoding='utf-8')
    print(f'\nDone. {len(review)} skipped or only partly filled, listed in {REVIEW}')


if __name__ == '__main__':
    main()
