"""
Grows the catalog past the imported sets, which end around 2017: asks the discover-pull
Edge Function for the most popular movies (TMDB, by votes) or books (Hardcover, by
readers) from --year-from on, one page of 20 per call. Titles already in the catalog are
skipped, so it is safe to stop and rerun; --start-page resumes where you left off.

Afterwards, run ml\\weekly.cmd: feel lines for everything new, proper themes for books.

Usage:
  python ml/seed_recent.py                       # movies and books, 100 pages each
  python ml/seed_recent.py --kind book --pages 50 --start-page 41
"""

from __future__ import annotations

import argparse
import os
import time
import getpass

from sb_client import connect_dev_client

ACTION = {'movie': 'seed_movies', 'book': 'seed_books'}
# Hardcover allows ~60 requests a minute across everyone using our token; one per
# 2 s leaves room for the app's own searches
PAUSE = {'movie': 0.0, 'book': 2.0}


def seed(sb: object, kind: str, year_from: int, start: int, pages: int) -> int:
    total = 0
    last = start + pages - 1
    for page in range(start, last + 1):
        body = {'action': ACTION[kind], 'page': page, 'yearFrom': year_from}
        try:
            res = sb.request('POST', '/functions/v1/discover-pull', body, timeout=150)
        except RuntimeError as err:
            if 'HTTP 401' in str(err):
                # the login lasts an hour; a long book run outlives it
                sb.sign_in(os.environ['RA_EMAIL'], os.environ['RA_PASSWORD'])
            elif 'HTTP 546' in str(err):
                time.sleep(10)  # worker ran out of resources: a fresh one usually copes
            else:
                raise
            res = sb.request('POST', '/functions/v1/discover-pull', body, timeout=150)
        if not isinstance(res, dict) or 'added' not in res:
            raise SystemExit(f'{kind} page {page} failed: {res}  (resume with --kind {kind} --start-page {page})')
        total += int(res['added'])
        print(f'{kind}s page {page}/{last}: +{res["added"]} new, {res["skipped"]} skipped  (total +{total})')
        if page >= int(res.get('totalPages') or 0):
            break
        time.sleep(PAUSE[kind])
    return total


def main() -> None:
    parser = argparse.ArgumentParser(description='Seed recent movies and books.')
    parser.add_argument('--kind', choices=['movie', 'book', 'both'], default='both')
    parser.add_argument('--year-from', type=int, default=2018)
    parser.add_argument('--pages', type=int, default=100)
    parser.add_argument('--start-page', type=int, default=1)
    args = parser.parse_args()

    os.environ.setdefault('RA_EMAIL', input('RateAnything dev account email: ').strip())
    if 'RA_PASSWORD' not in os.environ:
        os.environ['RA_PASSWORD'] = getpass.getpass('Password: ')
    sb = connect_dev_client()
    kinds = ['movie', 'book'] if args.kind == 'both' else [args.kind]
    for kind in kinds:
        added = seed(sb, kind, args.year_from, args.start_page, args.pages)
        print(f'{kind}s done: {added} added.')
    print('Next: run ml\\weekly.cmd for feel lines and book themes.')


if __name__ == '__main__':
    main()
