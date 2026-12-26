import { describe, expect, it } from 'vitest';
import {
  CREDIT_ROLES,
  STATUS_META,
  STATUS_ORDER,
  castPhoto,
  errText,
  statusLabel,
  year
} from './labels';
import { STATUS } from './shelf';
import type { Status } from './shelf';
import type { MediaType } from './labels';

const TYPES: MediaType[] = ['game', 'movie', 'book'];
const ALL: Status[] = [STATUS.notStarted, STATUS.shelved, STATUS.inProgress, STATUS.finished, STATUS.gaveUp];

describe('statusLabel', () => {
  it('uses the word each medium uses for being part-way through', () => {
    expect(statusLabel(STATUS.inProgress, 'game')).toBe('Playing');
    expect(statusLabel(STATUS.inProgress, 'movie')).toBe('Watching');
    expect(statusLabel(STATUS.inProgress, 'book')).toBe('Reading');
  });

  it('and for being done', () => {
    expect(statusLabel(STATUS.finished, 'game')).toBe('Finished');
    expect(statusLabel(STATUS.finished, 'movie')).toBe('Watched');
    expect(statusLabel(STATUS.finished, 'book')).toBe('Read');
  });

  it('names Not started per type', () => {
    expect(statusLabel(STATUS.notStarted, 'game')).toBe('Want to play');
    expect(statusLabel(STATUS.notStarted, 'movie')).toBe('Want to watch');
    expect(statusLabel(STATUS.notStarted, 'book')).toBe('Want to read');
  });

  it('shares the rest, because "Shelved" reads the same for all three', () => {
    for (const t of TYPES) {
      expect(statusLabel(STATUS.shelved, t)).toBe('Shelved');
      expect(statusLabel(STATUS.gaveUp, t)).toBe('Gave up');
    }
  });

  it('never returns an empty label for any status and type', () => {
    // the lookup falls through two tables; a gap in either would render a blank menu
    for (const s of ALL) for (const t of TYPES) expect(statusLabel(s, t)).toBeTruthy();
  });
});

describe('STATUS_META and STATUS_ORDER', () => {
  it('describes every status', () => {
    for (const s of ALL) {
      expect(STATUS_META[s].label).toBeTruthy();
      expect(STATUS_META[s].dot).toMatch(/^var\(--color-/);
      expect(STATUS_META[s].pill.background).toContain('color-mix');
    }
  });

  it('offers every status exactly once in the menu', () => {
    // a duplicate renders two identical rows; a missing one is unreachable
    expect([...STATUS_ORDER].sort()).toEqual([...ALL].sort());
    expect(new Set(STATUS_ORDER).size).toBe(STATUS_ORDER.length);
  });

  it('starts at not-started, so taking a start back is the first option', () => {
    expect(STATUS_ORDER[0]).toBe(STATUS.notStarted);
  });
});

describe('CREDIT_ROLES', () => {
  it('names a maker and a releaser for each medium', () => {
    expect(CREDIT_ROLES.game).toEqual(['developer', 'publisher']);
    expect(CREDIT_ROLES.movie).toEqual(['director', 'studio']);
    expect(CREDIT_ROLES.book).toEqual(['author', 'publisher']);
  });

  it('is lower case, because it is matched against media_credits.role', () => {
    for (const t of TYPES) for (const role of CREDIT_ROLES[t]) expect(role).toBe(role.toLowerCase());
  });
});

describe('castPhoto', () => {
  it('builds a TMDB URL at the size asked for', () => {
    expect(castPhoto('/abc.jpg')).toBe('https://image.tmdb.org/t/p/w342/abc.jpg');
    expect(castPhoto('/abc.jpg', 'w185')).toBe('https://image.tmdb.org/t/p/w185/abc.jpg');
  });

  it('stays null for an actor with no photo, rather than a broken URL', () => {
    // the stored value is a path like "/abc.jpg", and TMDB sends null for plenty of
    // minor cast — rendering .../t/p/w342null would be a 404 in every card
    expect(castPhoto(null)).toBeNull();
    expect(castPhoto('')).toBeNull();
  });
});

describe('year', () => {
  it('takes the year off a date column', () => {
    expect(year('2017-12-20')).toBe('2017');
    expect(year('1999-01-01T00:00:00Z')).toBe('1999');
  });

  it('is null when nobody recorded one', () => {
    // announced-but-undated titles are common in IGDB; "null" under a cover is worse
    // than nothing at all
    expect(year(null)).toBeNull();
    expect(year('')).toBeNull();
  });
});

describe('errText', () => {
  it('reads the message off a Supabase rejection', () => {
    // Supabase rejects with a plain object, not an Error, so `instanceof Error`
    // would throw away the only useful part and always show the fallback
    expect(errText({ message: 'duplicate key value', code: '23505' }, 'nope')).toBe('duplicate key value');
  });

  it('reads it off a real Error too', () => {
    expect(errText(new Error('network down'), 'nope')).toBe('network down');
  });

  it('never shows what the functions library says', () => {
    const refused = (status: number) => Object.assign(new Error('Edge Function returned a non-2xx status code'), { name: 'FunctionsHttpError', context: new Response('', { status }) });
    expect(errText(refused(500), 'Could not open it.')).toBe('Could not open it.');
    expect(errText(refused(429), 'nope')).toMatch(/^Too many requests/);
  });

  it('falls back on anything without a usable message', () => {
    expect(errText(null, 'Could not save that.')).toBe('Could not save that.');
    expect(errText(undefined, 'nope')).toBe('nope');
    expect(errText('a bare string', 'nope')).toBe('nope');
    expect(errText({ code: '42703' }, 'nope')).toBe('nope');
    expect(errText({ message: '' }, 'nope')).toBe('nope'); // empty is not a message
    expect(errText({ message: 42 }, 'nope')).toBe('nope'); // nor is a number
  });
});
