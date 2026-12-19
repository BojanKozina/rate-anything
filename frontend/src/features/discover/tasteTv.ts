import type { DiscoverFilter } from './api';
import type { LibraryItem } from '@/features/library/api';
import type { MediaType } from '@/features/library/labels';

export type TasteTvDim = {
  id: number;
  name: string;
  start: number;
};

export type TasteTvCandidate = {
  id: number;
  title: string;
  kind: MediaType;
  year: string;
  rating: number | null;
  baseScore: number;
  cover: string | null;
  vec: number[];
};

export type TasteTvSeedMeta = {
  id: number;
  title: string;
  kind: MediaType;
  year: string;
  cover: string | null;
};

export type TasteTvPool = {
  seed: TasteTvSeedMeta & { dims: TasteTvDim[] };
  candidates: TasteTvCandidate[];
};

export type TasteTvRanked = TasteTvCandidate & {
  score: number;
  matchPct: number;
};

export type TasteTvSavedState = {
  vals: number[];
  slots: number[];
  yrs?: [number, number];
};

export const Y_MIN = 1950;
export const Y_MAX = 2026;

export function yearPct(y: number): string {
  const frac = Math.max(0, Math.min(1, (y - Y_MIN) / (Y_MAX - Y_MIN)));
  return `calc(10px + (100% - 20px) * ${frac.toFixed(4)})`;
}

export function yearEndLabel(y: number, isEnd = false): string {
  if (isEnd) return y >= Y_MAX ? 'NOW' : String(y);
  return y <= Y_MIN ? 'ANY' : String(y);
}

export function formatYearReadout(yrs: readonly [number, number]): string {
  const [from, to] = yrs;
  if (from <= Y_MIN && to >= Y_MAX) return 'ANY YEAR';
  if (from === to) return `${from} ONLY`;
  return `${yearEndLabel(from)} – ${yearEndLabel(to, true)}`;
}

export const TV_BANDS: ReadonlyArray<{ kind: DiscoverFilter; label: string }> = [
  { kind: 'all', label: 'ALL' },
  { kind: 'game', label: 'GAMES' },
  { kind: 'movie', label: 'FILMS' },
  { kind: 'book', label: 'BOOKS' }
];

export const BAND_DEG = [-60, -20, 20, 60] as const;

export const SEED_KIND_LABEL: Record<MediaType, string> = {
  game: 'Game',
  movie: 'Film',
  book: 'Book'
};

export const LIST_LABEL: Record<MediaType, string> = {
  game: 'Games backlog',
  movie: 'Watchlist',
  book: 'Reading list'
};

const HUE: Record<MediaType, number> = { game: 220, movie: 24, book: 275 };

export function clampKnob(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function knobWord(v: number): 'None' | 'Less' | 'Some' | 'More' | 'Max' {
  if (v <= 10) return 'None';
  if (v <= 35) return 'Less';
  if (v < 65) return 'Some';
  if (v < 90) return 'More';
  return 'Max';
}

export function knobAngle(v: number): number {
  return -135 + clampKnob(v) * 2.7;
}

/** Deterministic warm fallback cover colour when no poster/jacket image exists. */
export function flatCoverBg(title: string, kind: MediaType): string {
  const hash = [...title].reduce((acc, ch) => ((acc * 31 + ch.charCodeAt(0)) >>> 0), 7);
  const hue = HUE[kind] + (hash % 20) - 10;
  const sat = 32 + (hash % 14);
  const lit = 24 + (hash % 9);
  return `hsl(${hue} ${sat}% ${lit}%)`;
}

/** Four strongest themes become the initial knobs, preserving the seed's own order. */
export function defaultSlots(dims: readonly Pick<TasteTvDim, 'start'>[]): number[] {
  if (dims.length <= 4) return dims.map((_, i) => i);
  return dims
    .map((d, i) => [d.start, i] as const)
    .sort((a, b) => b[0] - a[0])
    .slice(0, 4)
    .map(([, i]) => i)
    .sort((a, b) => a - b);
}

/** Rank candidates in real time using 1 - mean(|candidate[i] - knob[i]/100|) over active dimensions, with a steeper soft penalty past 0.85 on `None` knobs. */
export function rankTasteTvPool(
  candidates: readonly TasteTvCandidate[],
  vals: readonly number[],
  band: DiscoverFilter,
  activeIndices?: readonly number[],
  yearRange?: readonly [number, number]
): TasteTvRanked[] {
  const indices = activeIndices && activeIndices.length ? activeIndices : vals.map((_, i) => i);
  const n = Math.max(1, indices.length);
  const want = vals.map(v => clampKnob(v) / 100);
  const lo = yearRange && yearRange[0] > Y_MIN ? yearRange[0] : -Infinity;
  const hi = yearRange && yearRange[1] < Y_MAX ? yearRange[1] : Infinity;
  const narrowed = Number.isFinite(lo) || Number.isFinite(hi);

  return candidates
    .filter(c => {
      if (band !== 'all' && c.kind !== band) return false;
      if (!narrowed) return true;
      const yr = Number(c.year);
      return Number.isFinite(yr) && yr > 0 && yr >= lo && yr <= hi;
    })
    .map(c => {
      let dist = 0;
      let maxedNonePenalty = 0;
      for (const i of indices) {
        const candVal = c.vec[i] ?? 0;
        const knob = clampKnob(vals[i] ?? 50);
        const target = want[i] ?? knob / 100;
        dist += Math.abs(candVal - target);
        // Penalize heavily when a candidate is >85% in a theme the user explicitly turned to None,
        // without hard-filtering anchored neighborhood picks.
        if (knob <= 10 && candVal > 0.85) {
          maxedNonePenalty += ((candVal - 0.85) / 0.15) * 0.25;
        }
      }
      const score = Math.max(0, Math.min(1, 1 - dist / n - maxedNonePenalty));
      return {
        ...c,
        score,
        matchPct: Math.round(score * 100)
      };
    })
    .sort((a, b) => b.score - a.score || b.baseScore - a.baseScore || a.id - b.id);
}

/** Plain-English summary explaining how the current pick aligns with active, non-`None` tuned themes. */
export function explainTasteTvMatch(
  candidate: Pick<TasteTvCandidate, 'vec'>,
  dims: readonly TasteTvDim[],
  seedTitle: string,
  activeIndices?: readonly number[],
  vals?: readonly number[]
): string {
  const indices = activeIndices && activeIndices.length ? activeIndices : dims.map((_, i) => i);
  const activeDims = indices
    .map(i => ({ idx: i, name: dims[i]?.name ?? '' }))
    .filter(d => d.name && (!vals || clampKnob(vals[d.idx] ?? 50) > 10));
  const hi = activeDims.filter(d => (candidate.vec[d.idx] ?? 0) >= 0.7).map(d => d.name.toLowerCase());
  const lo = activeDims.filter(d => (candidate.vec[d.idx] ?? 0) <= 0.2).map(d => d.name.toLowerCase());
  const lead = hi.length ? `Lots of ${hi.slice(0, 2).join(' and ')}` : 'A bit of everything';
  const tail = lo.length ? `, not much ${lo[0]}` : '';
  return `${lead}${tail}. Close to ${seedTitle}, the one you tuned from.`;
}

export type TasteTvSeedSource = Pick<
  LibraryItem,
  'mediaId' | 'title' | 'type' | 'cover' | 'status' | 'rating' | 'favourited' | 'addedAt' | 'ratedAt'
> & { year?: string | null };

/** Pick top-rated/favourited shelf items across all three media for "Tuned from". */
export function selectBalancedSeeds(
  items: readonly TasteTvSeedSource[],
  maxSeeds = 5
): TasteTvSeedMeta[] {
  const eligible = items
    .filter(it => it.status !== 'gave_up' && (it.favourited || it.rating >= 3.5 || it.rating === 0))
    .slice()
    .sort((a, b) => {
      const favDiff = Number(b.favourited) - Number(a.favourited);
      if (favDiff !== 0) return favDiff;
      const rateDiff = (b.rating || 3.5) - (a.rating || 3.5);
      if (rateDiff !== 0) return rateDiff;
      return String(b.ratedAt || b.addedAt || '').localeCompare(String(a.ratedAt || a.addedAt || ''));
    });

  const queues: Record<MediaType, TasteTvSeedSource[]> = {
    game: eligible.filter(i => i.type === 'game'),
    movie: eligible.filter(i => i.type === 'movie'),
    book: eligible.filter(i => i.type === 'book')
  };

  const picked: TasteTvSeedMeta[] = [];
  const seen = new Set<number>();
  let added = true;
  while (picked.length < maxSeeds && added) {
    added = false;
    for (const kind of ['game', 'movie', 'book'] as const) {
      const next = queues[kind].shift();
      if (!next || seen.has(next.mediaId)) continue;
      seen.add(next.mediaId);
      picked.push({
        id: next.mediaId,
        title: next.title,
        kind: next.type,
        year: next.year ?? '',
        cover: next.cover ?? null
      });
      added = true;
      if (picked.length >= maxSeeds) break;
    }
  }
  return picked;
}

const STORAGE_KEY = 'ra:taste-tv:v2';

export type TasteTvUiSession = {
  activeSeedId: number | null;
  bandIdx: number;
  channel: number;
  drawerOpen: boolean;
  customSeeds: TasteTvSeedMeta[];
  bySeed: Record<number, TasteTvSavedState>;
};

const EMPTY_SESSION: TasteTvUiSession = {
  activeSeedId: null,
  bandIdx: 0,
  channel: 0,
  drawerOpen: false,
  customSeeds: [],
  bySeed: {}
};

export function readTasteTvSession(): Record<number, TasteTvSavedState> {
  return readTasteTvUiSession().bySeed;
}

export function writeTasteTvSession(bySeed: Record<number, TasteTvSavedState>) {
  const cur = readTasteTvUiSession();
  writeTasteTvUiSession({ ...cur, bySeed });
}

export function readTasteTvUiSession(): TasteTvUiSession {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_SESSION;
    const parsed = JSON.parse(raw) as Partial<TasteTvUiSession> | null;
    if (!parsed || typeof parsed !== 'object') return EMPTY_SESSION;
    return {
      activeSeedId: typeof parsed.activeSeedId === 'number' ? parsed.activeSeedId : null,
      bandIdx: typeof parsed.bandIdx === 'number' ? parsed.bandIdx : 0,
      channel: typeof parsed.channel === 'number' ? parsed.channel : 0,
      drawerOpen: Boolean(parsed.drawerOpen),
      customSeeds: Array.isArray(parsed.customSeeds) ? parsed.customSeeds : [],
      bySeed: parsed.bySeed && typeof parsed.bySeed === 'object' ? parsed.bySeed : {}
    };
  } catch {
    return EMPTY_SESSION;
  }
}

export function writeTasteTvUiSession(state: TasteTvUiSession) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Quota or private mode: session state stays in memory.
  }
}

export type TasteTvQuote = {
  line: string;
  source: string;
  media: MediaType;
  isOriginal: boolean;
};

// [line, source, media, isOriginal]; rewrites render as "Not quite {source}".
export const TASTE_TV_QUOTES: readonly TasteTvQuote[] = [
  { line: 'Not all who wander are lost. This channel is, though.', source: 'The Lord of the Rings', media: 'book', isOriginal: false },
  { line: 'Nothing on this channel. So it goes.', source: 'Slaughterhouse-Five', media: 'book', isOriginal: false },
  { line: 'Big Brother is watching. There’s just nothing to watch.', source: '1984', media: 'book', isOriginal: false },
  { line: 'Don’t Panic.', source: 'The Hitchhiker’s Guide to the Galaxy', media: 'book', isOriginal: true },
  { line: 'The sky above the port was the colour of this screen.', source: 'Neuromancer', media: 'book', isOriginal: false },
  { line: 'Stop believing in the static. It doesn’t go away.', source: 'VALIS', media: 'book', isOriginal: false },
  { line: 'All channels are equal, but this one is more empty than others.', source: 'Animal Farm', media: 'book', isOriginal: false },
  { line: 'So we beat on, boats against the current, borne back ceaselessly into the past.', source: 'The Great Gatsby', media: 'book', isOriginal: true },
  { line: 'I must not fear. Fear is the mind-killer.', source: 'Dune', media: 'book', isOriginal: true },
  { line: 'Call me Ishmael. I’ve been hunting a match for ages.', source: 'Moby-Dick', media: 'book', isOriginal: false },
  { line: 'Houston, we have no picks.', source: 'Apollo 13', media: 'movie', isOriginal: false },
  { line: 'Nothing here. It’ll be back.', source: 'The Terminator', media: 'movie', isOriginal: false },
  { line: 'Toto, I’ve a feeling we’re not in range anymore.', source: 'The Wizard of Oz', media: 'movie', isOriginal: false },
  { line: 'There is no spoon. There is no match either.', source: 'The Matrix', media: 'movie', isOriginal: false },
  { line: 'What we’ve got here is failure to recommend.', source: 'Cool Hand Luke', media: 'movie', isOriginal: false },
  { line: 'I’m sorry, Dave. I’m afraid I can’t find that.', source: '2001: A Space Odyssey', media: 'movie', isOriginal: false },
  { line: 'May the Force be with you.', source: 'Star Wars', media: 'movie', isOriginal: true },
  { line: 'Why so serious?', source: 'The Dark Knight', media: 'movie', isOriginal: true },
  { line: 'Roads? Where we’re going, we don’t need roads.', source: 'Back to the Future', media: 'movie', isOriginal: true },
  { line: 'Make it an offer it can refuse: try another band.', source: 'The Godfather', media: 'movie', isOriginal: false },
  { line: 'War. War never changes.', source: 'Fallout', media: 'game', isOriginal: true },
  { line: 'Hey! Listen! There’s nothing on.', source: 'The Legend of Zelda: Ocarina of Time', media: 'game', isOriginal: false },
  { line: 'It’s dangerous to go alone! Take this.', source: 'The Legend of Zelda', media: 'game', isOriginal: true },
  { line: 'Sorry, but your pick is on another channel.', source: 'Super Mario Bros.', media: 'game', isOriginal: false },
  { line: 'The cake is a lie.', source: 'Portal', media: 'game', isOriginal: true },
  { line: 'Do a barrel roll!', source: 'Star Fox 64', media: 'game', isOriginal: true },
  { line: 'You forget a thousand things every day, pal. Make sure this is one of ’em.', source: 'Grand Theft Auto V', media: 'game', isOriginal: true },
  { line: 'Finish him! Oh. There’s no one here.', source: 'Mortal Kombat', media: 'game', isOriginal: false },
  { line: 'YOU DIED. Well, the signal did.', source: 'Dark Souls', media: 'game', isOriginal: false },
  { line: 'Praise the static!', source: 'Dark Souls', media: 'game', isOriginal: false }
];

/** Pick a random quote matching the active band without repeating `excludeIdx`. */
export function pickEmptyQuote(
  bandKind: DiscoverFilter,
  excludeIdx?: number | null
): { index: number; quote: TasteTvQuote } {
  const pool = TASTE_TV_QUOTES.map((q, idx) => ({ q, idx })).filter(
    ({ q }) => bandKind === 'all' || q.media === bandKind
  );
  const candidates =
    pool.length > 1 && excludeIdx != null ? pool.filter(p => p.idx !== excludeIdx) : pool;
  const chosen = candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0]!;
  return { index: chosen.idx, quote: chosen.q };
}
