/**
 * The three widgets that are about other people.
 *
 * Their own file because they are the only widgets that do not run on the shelf the
 * grid already has: each asks the database a question only the server can answer —
 * what everyone else scored this, what a friend loved that you have not met — and so
 * each carries a fetch, a loading state and an error state the other ten never need.
 *
 * All three take the media filter as a fetch argument rather than filtering what came
 * back: a top ten of hot takes filtered down to books is not the top ten books.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Check, ChevronLeft, ChevronRight, Flame, People, Star, Tv } from '@/components/icons';
import { openAdd } from '@/app/layout/LiquidAdd';
import { errText } from '@/features/library/api';
import { swatchOf } from '@/features/profile/data';
import { cachedRemote, fetchHotTakes, fetchPicks, fetchTwins, hydratePicksCovers, picksKey, takesKey, twinsKey } from './data';
import type { HotTake, Pick, Twin } from './data';
import {
  BacklogButton,
  Blank,
  Count,
  Cover,
  EmptyState,
  Head,
  MediaFilter,
  Pad,
  TYPE_LABEL,
  useOpenItem
} from './shell';
import type { WidgetProps } from './widgets';
import { byMedia } from './stats';
import type { Logged } from './stats';

/** What the crowd is called, per kind. "Harsher than 94% of players". */
const CROWD = { game: 'players', movie: 'viewers', book: 'readers' } as const;
/** The same word for the bar label, which is capitalised. */
const CROWD_ROW = { game: 'Players', movie: 'Viewers', book: 'Readers' } as const;

/** The plural the empty states use: "No movies where you're a star or more off". */
const PLURAL = { game: 'games', movie: 'movies', book: 'books' } as const;
const SINGULAR = { game: 'game', movie: 'movie', book: 'book' } as const;

/**
 * One fetch per widget, re-run when the filter changes.
 *
 * Every one of these three has the same three states and the same race to lose, so
 * they share one hook: a filter changed twice in a second must not let the first
 * answer land on top of the second.
 *
 * `key` names the cached answer: coming back to the home paints what is already
 * known instead of a skeleton, and the fetch underneath only moves what moved.
 */
function useRemote<T>(load: () => Promise<T>, deps: unknown[], fallback: T, key?: string) {
  const seed = () => (key ? cachedRemote<T>(key) : null);
  const [data, setData] = useState<T>(() => seed() ?? fallback);
  const [busy, setBusy] = useState(() => seed() === null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    const known = seed();
    if (known !== null) {
      setData(known);
      setError('');
    }
    // stale is better than blank: the old answer stays up while the new one is fetched
    setBusy(known === null);
    load()
      .then(d => {
        if (!alive) return;
        setData(d);
        setError('');
      })
      .catch(e => alive && setError(errText(e, 'Could not load this.')))
      .finally(() => alive && setBusy(false));

    return () => {
      alive = false;
    };
    // the caller lists what the fetch actually depends on; `load` is rebuilt each render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, busy, error };
}

/** The ‹ › pair the carousels share. */
function Arrows({ onStep }: { onStep: (d: number) => void }) {
  return (
    <>
      {([-1, 1] as const).map(d => (
        <button
          key={d}
          type="button"
          onClick={() => onStep(d)}
          aria-label={d < 0 ? 'Previous' : 'Next'}
          className="no-drag flex h-[26px] w-[26px] shrink-0 cursor-pointer items-center justify-center rounded-control border border-white/16 transition-colors hover:bg-white/10"
        >
          {d < 0 ? <ChevronLeft size={12} /> : <ChevronRight size={12} />}
        </button>
      ))}
    </>
  );
}

// ================================================================== hot takes

/** One rating against the crowd's, as a bar on a track. */
function Bar({ label, ink, bar, value }: { label: string; ink: string; bar: string; value: string }) {
  return (
    <div className="grid grid-cols-[auto_1fr_34px] items-center gap-2">
      <span className="whitespace-nowrap text-micro font-bold" style={{ color: ink }}>{label}</span>
      <span className="h-1.5 rounded-full bg-white/8">
        <span
          className="block h-full rounded-full"
          style={{ width: `${Math.max(0, Math.min(100, (Number(value.replace(/[^\d.]/g, '')) / 5) * 100))}%`, background: bar }}
        />
      </span>
      <span className="text-right text-micro font-bold tabular-nums" style={{ color: ink }}>{value}</span>
    </div>
  );
}

export function HotTakes({ ctx, media, onMedia }: WidgetProps) {
  const [at, setAt] = useState(0);
  const open = useOpenItem();
  const { data, busy, error } = useRemote<HotTake[]>(
    () => fetchHotTakes(media),
    [media, ctx.items],
    [],
    takesKey(media)
  );

  // the list changes under us when the filter does, so the index has to come back
  const index = data.length ? at % data.length : 0;
  const take = data[index];
  useEffect(() => setAt(0), [media]);

  const body = () => {
    if (error) throw new Error(error); // the tile's boundary shows it, with Retry
    if (busy && !data.length) return <Blank>Working it out…</Blank>;
    if (!take) {
  
    return (
        <EmptyState
          icon={<Flame />}
          tint="rgba(255,113,113,.16)"
          ink="#FF9A9A"
          title={media === 'all' ? 'No hot takes yet' : 'You agree with everyone'}
          action={{ label: 'Rate more media', onClick: () => openAdd() }}
        >
          {media === 'all'
            ? 'When your rating is a star or more away from everyone else’s, it shows up here.'
            : `No ${PLURAL[media as 'game' | 'movie' | 'book']} where you’re a star or more off the average.`}
        </EmptyState>
      );
    }


    return (
      <div className="flex min-h-0 flex-1 items-center gap-3.5">
        <button
          type="button"
          onClick={() => open(take.type, take.mediaId)}
          className="no-drag h-full shrink-0 cursor-pointer"
          style={{ maxHeight: 170 }}
        >
          <Cover src={take.cover} alt={take.title} className="h-full rounded-card aspect-3/4" />
        </button>

        <div className="flex min-w-0 flex-1 flex-col justify-center gap-2">
          <button
            type="button"
            onClick={() => open(take.type, take.mediaId)}
            className="no-drag cursor-pointer truncate text-left text-body font-extrabold hover:underline"
          >
            {take.title}
          </button>

          <div className="flex flex-col gap-1.5">
            <Bar label="You" ink="#FF9A9A" bar="#FF7171" value={`★ ${take.yours}`} />
            <Bar
              label={CROWD_ROW[take.type]}
              ink="rgba(255,255,255,.65)"
              bar="rgba(255,255,255,.5)"
              value={`★ ${take.theirs}`}
            />
          </div>

          <span
            className="truncate text-meta font-bold"
            style={{ color: take.harsher ? '#FF9A9A' : 'var(--color-mint)' }}
          >
            {take.harsher ? 'Harsher' : 'Kinder'} than {take.beat}% of {CROWD[take.type]}
          </span>
        </div>
      </div>
    );
  };

  return (
    <Pad>
      <Head title="Hot takes" media={media} onMedia={onMedia}>
        {data.length > 0 && <Count>{index + 1} of {data.length}</Count>}
        {data.length > 1 && <Arrows onStep={d => setAt(a => (a + d + data.length) % data.length)} />}
      </Head>
      {body()}
    </Pad>
  );
}

// ========================================================= because you liked

export function Because({ ctx, media, onMedia, w, h }: WidgetProps) {
  const [at, setAt] = useState(0);
  const open = useOpenItem();
  const navigate = useNavigate();
  const padRef = useRef<HTMLDivElement>(null);
  const hydratedRef = useRef<Set<number>>(new Set());
  const [boxW, setBoxW] = useState(0);
  /** Added here and now: the fetch excludes shelved titles, so it cannot tell us. */
  const [added, setAdded] = useState<ReadonlySet<number>>(new Set());

  useEffect(() => {
    const el = padRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => {
      const next = Math.round(entries[0]?.contentRect.width ?? 0);
      if (next > 0) setBoxW(next);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ★5 only, newest first: the seeds are the things the user was surest about
  const seeds = byMedia(ctx.items, 'all').filter(i => i.rating >= 5);
  const ordered = [...seeds].sort((a, b) => (b.ratedAt ?? '').localeCompare(a.ratedAt ?? ''));
  const seed = ordered.length ? ordered[at % ordered.length] : null;

  const { data, busy, error } = useRemote<Pick[]>(
    () => (seed ? fetchPicks(seed.mediaId, media) : Promise.resolve([])),
    [seed?.mediaId, media],
    [],
    seed ? picksKey(seed.mediaId, media) : undefined
  );
  const [patchedCovers, setPatchedCovers] = useState<Record<number, string>>({});

  useEffect(() => {
    const need = data
      .filter(p => !hydratedRef.current.has(p.mediaId) && (!p.cover || /gr-assets\.com\/books\/\d+[ms]\//i.test(p.cover)))
      .map(p => p.mediaId);
    if (!need.length) return;
    need.forEach(id => hydratedRef.current.add(id));
    let cancelled = false;
    void hydratePicksCovers(need).then(res => {
      if (cancelled) return;
      const next: Record<number, string> = {};
      for (const [id, info] of Object.entries(res)) {
        if (info?.cover) next[Number(id)] = info.cover;
      }
      if (Object.keys(next).length) setPatchedCovers(prev => ({ ...prev, ...next }));
    });
    return () => {
      cancelled = true;
    };
  }, [data]);

  useEffect(() => setAt(0), [media]);

  const toggle = async (p: Pick) => {
    const on = !added.has(p.mediaId);
    setAdded(s => {
      const next = new Set(s);
      if (on) next.add(p.mediaId);
      else next.delete(p.mediaId);
      return next;
    });
    await ctx.shelve(p.mediaId, on).catch(() => {
      // put the button back rather than lie about what is on the shelf
      setAdded(s => {
        const next = new Set(s);
        if (on) next.delete(p.mediaId);
        else next.add(p.mediaId);
        return next;
      });
    });
  };

  const filtered = media !== 'all';
  const kind = media as 'game' | 'movie' | 'book';

  // Use measured inner box width when available; fall back to grid columns in jsdom tests.
  const innerW = boxW > 44 ? boxW - 44 : Math.max(660, w * 90 + (w - 1) * 18 - 44);
  const stripCount = Math.max(1, Math.floor((innerW - 196 + 14) / 264));
  const rowCount = Math.max(2, Math.floor((innerW + 14) / 164));
  const gridW = Math.max(160, innerW - 560);
  const gridCols = Math.max(1, Math.floor((gridW + 14) / 139));

  const busySpin = (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={busy ? 'animate-spin' : ''}
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <polyline points="21 3 21 9 15 9" />
    </svg>
  );

  const seedChip = !filtered && seed && (
    <span className="because-seed">
      <Cover src={seed.cover} alt={seed.title} className="h-[18px] w-3.5 shrink-0 rounded-control" />
      <span className="min-w-0 truncate text-micro font-extrabold text-white">{seed.title}</span>
      <span className="shrink-0 text-micro text-gold">★5</span>
    </span>
  );

  const anotherBtn = !filtered && ordered.length > 1 && (
    <button
      type="button"
      disabled={busy}
      onClick={() => setAt(a => (a + 1) % ordered.length)}
      className="no-drag because-btn shrink-0 cursor-pointer"
    >
      {busySpin}
      <span>{busy ? 'Loading' : 'Another'}</span>
    </button>
  );

  const plusButton = (p: Pick) => {
    const on = added.has(p.mediaId);
    return (
      <button
        type="button"
        aria-pressed={on}
        aria-label={on ? `In backlog: remove ${p.title}` : `Backlog: add ${p.title}`}
        onClick={() => void toggle(p)}
        className="no-drag because-plus"
      >
        <span className="sr-only">{on ? 'In backlog' : 'Backlog'}</span>
        {on ? <Check size={14} aria-hidden /> : <span className="text-[16px] leading-none font-bold" aria-hidden>+</span>}
      </button>
    );
  };

  const switchingSkeleton = () => {
    if (h === 1) {
      return (
        <div role="status" aria-label="Updating recommendations" className="because-skel flex min-w-0 flex-1 gap-3.5 overflow-hidden">
          {Array.from({ length: stripCount }, (_, idx) => (
            <div key={idx} className="flex min-w-0 flex-1 items-center gap-2.5">
              <div className="h-full max-h-[146px] w-[96px] shrink-0 rounded-card bg-white/10" />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="h-2.5 w-20 rounded-control bg-white/12" />
                <div className="h-3.5 w-28 rounded-control bg-white/16" />
                <div className="h-6 w-20 rounded-control bg-white/10" />
              </div>
            </div>
          ))}
        </div>
      );
    }
    if (h === 2) {
      return (
        <div role="status" aria-label="Updating recommendations" className="because-skel flex min-h-0 flex-1 gap-3.5 overflow-hidden">
          {Array.from({ length: rowCount }, (_, idx) => (
            <div key={idx} className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="min-h-0 flex-1 rounded-card bg-white/10" />
              <div className="h-2.5 w-20 rounded-control bg-white/12" />
              <div className="h-3.5 w-24 rounded-control bg-white/16" />
              <div className="h-2.5 w-16 rounded-control bg-white/10" />
            </div>
          ))}
        </div>
      );
    }
    return (
      <div role="status" aria-label="Updating recommendations" className="because-skel flex min-h-0 flex-1 gap-6 overflow-hidden">
        <div className="flex shrink-0 gap-4.5">
          <div className="h-full w-[260px] rounded-card bg-white/10" />
          <div className="flex w-[240px] flex-col justify-center gap-3">
            <div className="h-3 w-28 rounded-control bg-white/12" />
            <div className="h-6 w-48 rounded-control bg-white/16" />
            <div className="h-1 w-full rounded-control bg-white/12" />
            <div className="h-3.5 w-44 rounded-control bg-white/12" />
            <div className="h-8 w-28 rounded-control bg-white/16" />
          </div>
        </div>
        <div
          className="grid min-h-0 flex-1 gap-3.5"
          style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: gridCols * 2 }, (_, idx) => (
            <div key={idx} className="flex min-h-0 flex-col gap-1.5">
              <div className="min-h-0 flex-1 rounded-card bg-white/10" />
              <div className="h-2.5 w-16 rounded-control bg-white/12" />
              <div className="h-3 w-20 rounded-control bg-white/14" />
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderPicksBody = () => {
    if (error) throw new Error(error); // the tile's boundary shows it, with Retry
    if (!ordered.length) {
      return (
        <EmptyState
          icon={<Star size={15} />}
          tint="color-mix(in oklab, var(--color-mint) 14%, transparent)"
          ink="var(--color-mint)"
          title="No picks yet"
        >
          Rate something ★5 and we’ll find games, movies and books like it.
        </EmptyState>
      );
    }
    if (busy && data.length > 0) return switchingSkeleton();
    if (busy && !data.length) return <Blank>Finding things you’ll like…</Blank>;
    if (!data.length) {
      return (
        <EmptyState
          icon={<Star size={15} />}
          tint="color-mix(in oklab, var(--color-mint) 14%, transparent)"
          ink="var(--color-mint)"
          title={filtered ? `No ${PLURAL[kind]} to suggest yet` : 'Nothing like it yet'}
        >
          {filtered
            ? `No ${PLURAL[kind]} picks for ${seed?.title ?? 'your library'} yet.`
            : `Nothing close enough to ${seed?.title ?? 'it'} turned up yet.`}
        </EmptyState>
      );
    }

    // Height 1: strip with left info column + adaptive row of full-height cards
    if (h === 1) {
      const stripItems = data.slice(0, stripCount);
      return (
        <div className="flex min-w-0 flex-1 gap-3.5 overflow-hidden">
          {stripItems.map(p => (
            <div key={p.mediaId} className="flex min-w-0 flex-1 items-stretch gap-2.5">
              <button
                type="button"
                onClick={() => open(p.type, p.mediaId)}
                className="no-drag shrink-0 cursor-pointer"
              >
                <Cover src={patchedCovers[p.mediaId] ?? p.cover} alt={p.title} className="h-full max-h-[146px] w-[96px] rounded-card" />
              </button>
              <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
                <span className="truncate text-micro font-extrabold">
                  <span style={{ color: `rgb(var(--media-${p.type}, 255 255 255))` }}>{TYPE_LABEL[p.type]}</span>
                  <span className="text-white/55"> · </span>
                  <span className="text-mint">{p.match}% match</span>
                </span>
                <button
                  type="button"
                  onClick={() => open(p.type, p.mediaId)}
                  title={p.title}
                  className="no-drag cursor-pointer text-left text-meta font-extrabold leading-[1.2] line-clamp-2 hover:underline"
                >
                  {p.title}
                </button>
                <span className="truncate text-micro text-white/60">{p.reason}</span>
                <div className="flex items-center gap-1.5 pt-1">
                  <BacklogButton on={added.has(p.mediaId)} onToggle={() => void toggle(p)} />
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/discover?view=tv&seed=${p.mediaId}`, {
                        state: { tuneSeedTitle: p.title }
                      })
                    }
                    className="no-drag inline-flex h-[26px] cursor-pointer items-center gap-1 rounded-control border border-white/16 px-2 text-micro font-bold text-white transition-colors hover:border-coral"
                  >
                    <Tv size={12} className="text-coral" />
                    Tune
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      );
    }

    // Height 2: poster row filling body height with bottom-right +/check button
    if (h === 2) {
      const rowItems = data.slice(0, rowCount);
      return (
        <div className="flex min-h-0 flex-1 gap-3.5 overflow-hidden">
          {rowItems.map(p => {
            const cover = patchedCovers[p.mediaId] ?? p.cover;
            return (
              <div key={p.mediaId} className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex min-h-0 flex-1 items-center justify-center">
                  <div className="relative h-full max-w-full aspect-[2/3] overflow-hidden rounded-card">
                    <button
                      type="button"
                      onClick={() => open(p.type, p.mediaId)}
                      className="no-drag block h-full w-full cursor-pointer"
                    >
                      <Cover src={cover} alt={p.title} className="h-full w-full rounded-card" />
                    </button>
                    {plusButton(p)}
                  </div>
                </div>
                <span className="truncate text-micro font-extrabold">
                  <span style={{ color: `rgb(var(--media-${p.type}, 255 255 255))` }}>{TYPE_LABEL[p.type]}</span>
                  <span className="text-white/55"> · </span>
                  <span className="text-mint">{p.match}% match</span>
                </span>
                <button
                  type="button"
                  onClick={() => open(p.type, p.mediaId)}
                  title={p.title}
                  className="no-drag cursor-pointer truncate text-left text-meta font-extrabold hover:underline"
                >
                  {p.title}
                </button>
                <span className="truncate text-micro text-white/55">{p.reason}</span>
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/discover?view=tv&seed=${p.mediaId}`, {
                      state: { tuneSeedTitle: p.title }
                    })
                  }
                  className="no-drag mt-0.5 inline-flex h-6 w-fit cursor-pointer items-center gap-1 rounded-control border border-white/16 px-2 text-micro font-bold text-white transition-colors hover:border-coral"
                >
                  <Tv size={12} className="text-coral" />
                  Tune
                </button>
              </div>
            );
          })}
        </div>
      );
    }

    // Height 3: featured best match left + 2-row poster grid right
    const featured = data[0];
    const gridItems = data.slice(1, 1 + gridCols * 2);
    const chips = featured.themes?.length ? featured.themes : featured.reason ? [featured.reason] : [];
    const featOn = added.has(featured.mediaId);

    return (
      <div className="flex min-h-0 flex-1 gap-6 overflow-hidden">
        <div className="flex min-h-0 shrink-0 gap-4.5">
          <button
            type="button"
            onClick={() => open(featured.type, featured.mediaId)}
            className="no-drag h-full shrink-0 cursor-pointer"
          >
            <Cover
              src={patchedCovers[featured.mediaId] ?? featured.cover}
              alt={featured.title}
              className="h-full w-[clamp(190px,22cqw,300px)] rounded-card"
            />
          </button>
          <div className="flex w-[240px] flex-col justify-center gap-2.5 overflow-hidden">
            <span className="truncate text-micro font-extrabold">
              <span style={{ color: `rgb(var(--media-${featured.type}, 255 255 255))` }}>
                {TYPE_LABEL[featured.type]}
              </span>
              {featured.year ? <span className="text-white/55"> · {featured.year}</span> : null}
              <span className="text-white/55"> · </span>
              <span className="text-mint">{featured.match}% match</span>
            </span>
            <button
              type="button"
              onClick={() => open(featured.type, featured.mediaId)}
              title={featured.title}
              className="no-drag cursor-pointer text-left text-title font-extrabold leading-[1.15] line-clamp-3 hover:underline"
            >
              {featured.title}
            </button>
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/8">
              <div className="h-full bg-coral" style={{ width: `${Math.min(100, Math.max(8, featured.match))}%` }} />
            </div>
            <p className="text-meta leading-snug text-white/70">
              {seed ? (
                <>
                  Because you rated <strong className="text-white">{seed.title}</strong> ★5.{' '}
                </>
              ) : null}
              {featured.reason}
            </p>
            {chips.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {chips.map(chip => (
                  <span
                    key={chip}
                    className="rounded-control bg-white/6 px-2 py-1 text-micro font-bold text-white/75"
                  >
                    {chip}
                  </span>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                aria-pressed={featOn}
                onClick={() => void toggle(featured)}
                className={`no-drag h-[34px] cursor-pointer rounded-control px-3.5 text-meta font-extrabold transition-colors ${
                  featOn
                    ? 'bg-mint/16 text-mint'
                    : 'bg-coral text-ink-inverse hover:bg-coral-hover'
                }`}
              >
                {featOn ? '✓ In backlog' : '+ Backlog'}
              </button>
              <button
                type="button"
                onClick={() => open(featured.type, featured.mediaId)}
                className="no-drag h-[34px] cursor-pointer rounded-control border border-white/16 px-3.5 text-meta font-bold text-white transition-colors hover:border-white/30"
              >
                Open
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate(`/discover?view=tv&seed=${featured.mediaId}`, {
                    state: { tuneSeedTitle: featured.title }
                  })
                }
                className="no-drag inline-flex h-[34px] cursor-pointer items-center gap-1.5 rounded-control border border-white/16 px-3 text-meta font-bold text-white transition-colors hover:border-coral"
              >
                <Tv size={14} className="text-coral" />
                Tune
              </button>
            </div>
          </div>
        </div>

        {gridItems.length > 0 && (
          <div
            className="grid min-h-0 flex-1 grid-rows-2 gap-3.5 overflow-hidden"
            style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}
          >
            {gridItems.map(p => {
              const cover = patchedCovers[p.mediaId] ?? p.cover;
              return (
                <div key={p.mediaId} className="flex min-h-0 min-w-0 flex-col gap-1">
                  <div className="flex min-h-0 flex-1 items-center justify-center">
                    <div className="relative h-full max-w-full aspect-[2/3] overflow-hidden rounded-card">
                      <button
                        type="button"
                        onClick={() => open(p.type, p.mediaId)}
                        className="no-drag block h-full w-full cursor-pointer"
                      >
                        <Cover src={cover} alt={p.title} className="h-full w-full rounded-card" />
                      </button>
                      {plusButton(p)}
                    </div>
                  </div>
                  <span className="truncate text-micro font-extrabold">
                    <span style={{ color: `rgb(var(--media-${p.type}, 255 255 255))` }}>{TYPE_LABEL[p.type]}</span>
                    <span className="text-white/55"> · </span>
                    <span className="text-mint">{p.match}%</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => open(p.type, p.mediaId)}
                    title={p.title}
                    className="no-drag cursor-pointer truncate text-left text-meta font-extrabold hover:underline"
                  >
                    {p.title}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  if (h === 1) {
    return (
      <Pad ref={padRef} className="!flex-row items-stretch !gap-4.5">
        <div className="flex w-[178px] shrink-0 flex-col justify-between gap-2">
          <span className="truncate text-body font-bold text-white/75">
            {filtered ? `${TYPE_LABEL[kind]}s for you` : 'Because you liked…'}
          </span>
          {seedChip ?? <span />}
          <div className="flex items-center gap-1.5">
            {anotherBtn}
            <MediaFilter value={media} onPick={onMedia} />
          </div>
        </div>
        <div className="flex min-w-0 flex-1 items-stretch">{renderPicksBody()}</div>
      </Pad>
    );
  }

  return (
    <Pad ref={padRef}>
      <Head
        title={filtered ? `${TYPE_LABEL[kind]}s for you` : 'Because you liked…'}
        media={media}
        onMedia={onMedia}
      >
        <div className="flex shrink-0 items-center gap-1.5">
          {seedChip}
          {anotherBtn}
        </div>
      </Head>
      {renderPicksBody()}
    </Pad>
  );
}

// ================================================================= taste twin

export function TasteTwin({ ctx, media, onMedia }: WidgetProps) {
  const [at, setAt] = useState(0);
  const open = useOpenItem();
  const navigate = useNavigate();
  const [added, setAdded] = useState(false);
  const { data, busy, error } = useRemote<Twin[]>(() => fetchTwins(media), [media], [], twinsKey(media));

  const index = data.length ? at % data.length : 0;
  const twin = data[index];
  useEffect(() => {
    setAt(0);
    setAdded(false);
  }, [media]);

  const shared =
    media === 'all' ? 'shared titles' : `shared ${PLURAL[media as 'game' | 'movie' | 'book']}`;

  const body = () => {
    if (error) throw new Error(error); // the tile's boundary shows it, with Retry
    if (busy && !data.length) return <Blank>Looking for your twin…</Blank>;
    if (!twin) {
      return (
        <EmptyState
          icon={<People />}
          tint="rgba(168,230,255,.14)"
          ink="#A8E6FF"
          title="No taste twin yet"
          action={{ label: 'Find friends', onClick: () => navigate('/profile', { state: { friends: true, from: 'home' } }) }}
        >
          Follow friends and rate 5 of the same things to see whose taste matches yours.
        </EmptyState>
      );
    }

    const swatch = swatchOf(twin.username, null)[2];

    return (
      <div className="twin-card flex min-h-0 flex-1 flex-col items-center gap-2 text-center">
        <div className="twin-mid my-auto flex w-full flex-col gap-2.5 text-left">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate(`/@${twin.username}`, { state: { from: 'home' } })}
              aria-label={`Open ${twin.username}'s profile`}
              className="no-drag group flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
            >
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-card text-body font-extrabold text-ink-inverse"
                style={{ background: twin.avatar ? undefined : swatch }}
                aria-hidden="true"
              >
                {twin.avatar ? (
                  <img src={twin.avatar} alt="" className="h-full w-full object-cover" />
                ) : (
                  twin.username.slice(0, 1).toUpperCase()
                )}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-body font-extrabold group-hover:underline" style={{ color: swatch }}>
                  {twin.username}
                </span>
                <span className="truncate text-micro text-white/65">
                  You agree on {twin.agree} of {twin.shared} {shared}
                </span>
              </span>
            </button>
            <span className="shrink-0 self-start text-title font-extrabold tabular-nums text-coral">{twin.match}%</span>
          </div>
          <div
            role="img"
            aria-label={`${twin.match}% match`}
            className="h-1 w-full overflow-hidden rounded-full bg-white/8"
          >
            <div className="h-full rounded-full bg-coral" style={{ width: `${twin.match}%` }} />
          </div>
        </div>
        {twin.pick && (
          <div className="flex w-full shrink-0 items-center gap-2.5 border-t border-white/8 pt-2.5 text-left">
            <button
              type="button"
              onClick={() => open(twin.pick!.type, twin.pick!.mediaId)}
              className="no-drag group flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
            >
              <Cover src={twin.pick.cover} alt={twin.pick.title} className="h-[30px] w-[23px] shrink-0 rounded-[4px]" />
              <span className="min-w-0 flex-1 truncate text-meta text-white/75">
                {twin.username} loved <span className="font-extrabold text-white group-hover:underline">{twin.pick.title}</span>
                <span className="text-amber"> ★ {twin.pick.rating}</span>
              </span>
            </button>
            <BacklogButton
              on={added}
              onToggle={() => {
                const on = !added;
                setAdded(on);
                void ctx.shelve(twin.pick!.mediaId, on).catch(() => setAdded(!on));
              }}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <Pad>
      <Head title="Taste twin" media={media} onMedia={onMedia}>
        {data.length > 1 && (
          <button
            type="button"
            onClick={() => {
              setAt(a => (a + 1) % data.length);
              setAdded(false); // the button belongs to the pick, and the pick just changed
            }}
            className="no-drag h-[26px] shrink-0 cursor-pointer rounded-control bg-white/6 px-2.5 text-micro font-extrabold transition-colors hover:bg-white/12"
          >
            Next twin
          </button>
        )}
      </Head>
      {body()}
    </Pad>
  );
}

export { SINGULAR, PLURAL };
export type { Logged };
