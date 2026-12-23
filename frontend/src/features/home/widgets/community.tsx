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
import { Check, ChevronLeft, ChevronRight } from '@/components/icons';
import { openAdd } from '@/app/layout/openAdd';
import { STATUS, errText, statusLabel } from '@/features/library/api';
import { useFriends } from '@/features/left/data';
import { SWATCHES, swatchOf } from '@/features/profile/data';
import { cachedRemote, fetchHotTakes, fetchPicks, fetchTwins, hydratePicksCovers, picksKey, takesKey, twinsKey } from './data';
import type { HotTake, Pick, Twin } from './data';
import {
  Blank,
  Acts,
  Cover,
  EmptyState,
  Head,
  MediaFilter,
  Pad,
  Poster,
  SMALL,
  Sub,
  TYPE_LABEL,
  Title,
  tight,
  ON_HOVER,
  useOpenItem,
  useWidth
} from './shell';
import type { WidgetProps } from './widgets';
import { byMedia } from './stats';
import { titled } from '@/features/library/menuTag';

/** What the crowd is called, per kind. "Harsher than 94% of players". */
const CROWD = { game: 'players', movie: 'viewers', book: 'readers' } as const;

/** The plural the empty states use: "No movies where you're a star or more off". */
const PLURAL = { game: 'games', movie: 'movies', book: 'books' } as const;
export const SINGULAR = { game: 'game', movie: 'movie', book: 'book' } as const;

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
          className="no-drag flex h-7 w-6 shrink-0 cursor-pointer items-center justify-center rounded-control text-ink/72 transition-colors hover:bg-ink/9 hover:text-white"
        >
          {d < 0 ? <ChevronLeft size={12} /> : <ChevronRight size={12} />}
        </button>
      ))}
    </>
  );
}

// ================================================================== hot takes

/** Your rating and everyone else's as two points on one line, one star to five. */
export function Scale({ yours, theirs, colour }: { yours: number; theirs: number; colour: string }) {
  // half a star sits on the end of the line rather than off it
  const at = (n: number) => Math.max(0, (n - 1) / 4);
  const [y, t] = [at(yours), at(theirs)];
  const close = Math.abs(y - t) < 0.32;
  // How far left of its dot a label starts, in % of its own width: centred, but two
  // near each other lean apart, and one at an end leans in.
  const lean = (x: number, other: number) => {
    const away = !close ? 50 : x < other ? 88 : 12;
    if (x < 0.13) return Math.min(away, 5);
    if (x > 0.87) return Math.max(away, 95);
    return close && x > other && other < 0.13 ? -8 : close && x < other && other > 0.87 ? 108 : away;
  };
  return (
    <div className="relative mx-2 my-1 h-7.5 shrink-0">
      <span className="absolute inset-x-0 top-5.5 h-0.5 bg-ink/16" />
      <span
        className="absolute top-5 h-1.5 rounded-full transition-all duration-500"
        style={{ left: `${Math.min(y, t) * 100}%`, width: `${Math.abs(y - t) * 100}%`, background: colour }}
      />
      {([[t, y, 'All', theirs, 'bg-ink-muted text-ink-muted'], [y, t, 'You', yours, 'bg-ink text-ink']] as const).map(([x, other, who, n, cls]) => (
        <span key={who} className={`absolute top-4 h-3.5 w-3.5 -translate-x-1/2 rounded-full transition-all duration-500 ${cls}`} style={{ left: `${x * 100}%` }}>
          <span
            className="absolute -top-4 left-1/2 whitespace-nowrap text-[13px] font-bold leading-none"
            style={{ transform: `translateX(${-lean(x, other)}%)` }}
          >
            {who} {n}
          </span>
        </span>
      ))}
    </div>
  );
}

export function HotTakes({ ctx, media, onMedia, w, h }: WidgetProps) {
  const [at, setAt] = useState(0);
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

  if (error) throw new Error(error); // the tile's boundary shows it, with Retry

  const head = (
    <Head title="Hot takes" media={media} onMedia={onMedia} bare={tight(w, h)}>
      {data.length > 1 && (
        <Arrows onStep={d => setAt(a => (a + d + data.length) % data.length)} />
      )}
    </Head>
  );

  if (!take) {
    return (
      <Pad>
        {head}
        {busy ? (
          <Blank>Working it out…</Blank>
        ) : (
          <EmptyState
            title={media === 'all' ? 'No hot takes yet' : 'You agree with everyone'}
            action={{ label: 'Rate more', onClick: () => openAdd() }}
          >
            {media === 'all'
              ? 'When your rating is a star or more away from everyone else’s, it shows up here.'
              : `No ${PLURAL[media as 'game' | 'movie' | 'book']} where you’re a star or more off the average.`}
          </EmptyState>
        )}
      </Pad>
    );
  }

  const colour = take.harsher ? 'var(--color-coral-soft)' : 'var(--color-mint)';
  return (
    <Poster item={take} w={w} h={h} head={head}>
      <Scale yours={take.yours} theirs={take.theirs} colour={colour} />
      <span className="mt-1 shrink-0 truncate text-meta font-bold" style={{ color: colour }}>
        {take.harsher ? 'Harsher' : 'Kinder'} than {take.beat}% of {CROWD[take.type]}
      </span>
    </Poster>
  );
}

// ========================================================= because you liked

export function Because({ ctx, media, onMedia, w, h }: WidgetProps) {
  const [at, setAt] = useState(0);
  const open = useOpenItem();
  const hydratedRef = useRef<Set<number>>(new Set());
  const [box, boxW] = useWidth();
  const [turned, setTurned] = useState(false);
  /** Added here and now: the fetch excludes shelved titles, so it cannot tell us. */
  const [added, setAdded] = useState<ReadonlySet<number>>(new Set());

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

  // as many large covers as the room holds; one row shows them small, with the words beside
  const room = boxW || w * 102 - 60;
  const count = h === 1 ? Math.max(3, Math.floor(w / 2.7)) : h === 2 ? Math.max(2, Math.floor((room + 18) / 200)) : Math.max(2, Math.ceil((room + 18) / 340));

  const anotherBtn = !filtered && ordered.length > 1 && (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setTurned(true);
        setAt(a => (a + 1) % ordered.length);
      }}
      className={SMALL}
    >
      {busy ? 'Loading' : 'Another'}
    </button>
  );

  const plusButton = (p: Pick) => {
    const on = added.has(p.mediaId);
    return (
      <button
        type="button"
        aria-pressed={on}
        aria-label={`${on ? 'On your list' : statusLabel(STATUS.notStarted, p.type)}: ${p.title}`}
        onClick={() => void toggle(p)}
        className="no-drag because-plus"
      >
        <span className="sr-only">{on ? 'On your list' : statusLabel(STATUS.notStarted, p.type)}</span>
        {on ? <Check size={14} aria-hidden /> : <span className="text-[16px] leading-none font-bold" aria-hidden>+</span>}
      </button>
    );
  };

  const switchingSkeleton = () => (
    <div role="status" aria-label="Updating recommendations" className="because-skel flex min-h-0 flex-1 items-center gap-4.5">
      {Array.from({ length: count }, (_, i) =>
        h === 1 ? (
          <div key={i} className="flex min-w-0 flex-1 items-center gap-3.5">
            <div className="h-28 w-21 shrink-0 rounded-[6px] bg-ink/10" />
            <div className="h-3.5 w-24 rounded-control bg-ink/14" />
          </div>
        ) : (
          <div key={i} className="flex h-full min-w-0 flex-1 flex-col gap-2.5">
            <div className="min-h-0 flex-1 rounded-[6px] bg-ink/10" />
            <div className="h-3.5 w-24 rounded-control bg-ink/14" />
            <div className="h-3 w-16 rounded-control bg-ink/10" />
          </div>
        )
      )}
    </div>
  );

  const renderPicksBody = () => {
    if (error) throw new Error(error); // the tile's boundary shows it, with Retry
    if (!ordered.length) {
      return (
        <>
          <EmptyState title="No picks yet" action={{ label: 'Rate something', onClick: () => openAdd() }}>
            Rate something ★5 and we’ll find games, movies and books like it.
          </EmptyState>
          {h > 1 && (
            <span aria-hidden className="flex h-37.5 shrink-0 gap-3.5">
              {[0, 1, 2, 3, 4].map(i => <span key={i} className="flex-1 rounded-control border-2 border-dashed border-ink/16" />)}
            </span>
          )}
        </>
      );
    }
    if (busy && data.length > 0) return switchingSkeleton();
    if (busy && !data.length) return <Blank>Finding things you’ll like…</Blank>;
    if (!data.length) {
      return (
        <EmptyState
          title={filtered ? `No ${PLURAL[kind]} to suggest yet` : 'Nothing like it yet'}
        >
          {filtered
            ? `No ${PLURAL[kind]} picks for ${seed?.title ?? 'your library'} yet.`
            : `Nothing close enough to ${seed?.title ?? 'it'} turned up yet.`}
        </EmptyState>
      );
    }

    return (
      <div key={seed?.mediaId} className={`flex min-h-0 flex-1 gap-4.5 ${h === 2 ? '' : 'items-center'}`}>
        {data.slice(0, count).map((p, i) => (
          <div
            key={p.mediaId}
            {...titled({ ...p, cover: patchedCovers[p.mediaId] ?? p.cover })}
            title={p.reason}
            className={`group/pick relative min-w-0 flex-1 ${turned ? 'slide-in' : ''} ${h === 1 ? 'grid grid-cols-[84px_minmax(0,1fr)] items-center gap-3.5' : 'flex flex-col'}`}
            style={{ ['--dx' as string]: '70px', animationDelay: `${i * 45}ms` }}
          >
            <div
              className={`relative overflow-hidden rounded-[6px] ring-1 ring-ink/13 ${
                h === 1
                  ? 'h-28'
                  : `transition-transform duration-300 motion-safe:group-hover/pick:-translate-y-1.5 ${h === 2 ? 'min-h-0 flex-1' : 'aspect-3/4'}`
              }`}
            >
              <button type="button" onClick={() => open(p.type, p.mediaId)} aria-label={`Open ${p.title}`} className="no-drag block h-full w-full cursor-pointer">
                <Cover src={patchedCovers[p.mediaId] ?? p.cover} alt={p.title} className="h-full w-full" />
              </button>
              {plusButton(p)}
            </div>
            <span className={`flex min-w-0 flex-col ${h === 1 ? '' : 'mt-2.5'}`}>
              <button type="button" onClick={() => open(p.type, p.mediaId)} className="no-drag cursor-pointer truncate text-left text-body font-bold leading-5 hover:underline">
                {p.title}
              </button>
              <span className="truncate text-[13px] leading-4.5 text-ink/65">{TYPE_LABEL[p.type]}, {p.match}%</span>
            </span>
          </div>
        ))}
      </div>
    );
  };

  return (
    <Pad ref={box} className={h === 1 ? '!gap-2 !pb-4 !pr-4.5 !pt-3.5' : '!gap-3.5'}>
      <div className="flex min-h-8 shrink-0 items-center gap-2">
        <Title>
          {filtered ? `${TYPE_LABEL[kind]}s for you` : seed ? <>Because you liked <span {...titled(seed)} className="text-ink">{seed.title}</span></> : 'Because you liked…'}
        </Title>
        <MediaFilter value={media} onPick={onMedia} />
        {anotherBtn}
      </div>
      {renderPicksBody()}
    </Pad>
  );
}

// ================================================================= taste twin

export function TasteTwin({ ctx, media, onMedia, h }: WidgetProps) {
  const [at, setAt] = useState(0);
  const open = useOpenItem();
  const navigate = useNavigate();
  const [added, setAdded] = useState(false);
  const { data, busy, error } = useRemote<Twin[]>(() => fetchTwins(media), [media], [], twinsKey(media));

  const index = data.length ? at % data.length : 0;
  const twin = data[index];
  const friends = useFriends(!busy && !twin);
  useEffect(() => {
    setAt(0);
    setAdded(false);
  }, [media]);

  if (error) throw new Error(error); // the tile's boundary shows it, with Retry

  const head = <Head title="Taste twin" media={media} onMedia={onMedia} />;
  if (!twin) {
    return (
      <Pad>
        {head}
        {busy ? (
          <Blank>Looking for your twin…</Blank>
        ) : (
          <EmptyState
            title="No taste twin yet"
            action={friends?.length ? undefined : { label: 'Find friends', onClick: () => navigate('/profile', { state: { friends: true, from: 'home' } }) }}
          >
            {friends?.length ? 'You and a friend need to rate 5 of the same things first.' : 'Follow friends and rate 5 of the same things to see whose taste matches yours.'}
          </EmptyState>
        )}
      </Pad>
    );
  }

  // yours is coral, so a twin whose colour is coral too takes the next one along
  const own = swatchOf(twin.username, null);
  const swatch = own[0] === 'coral' ? SWATCHES[2][2] : own[2];
  // the more you agree, the more the two circles cover each other
  const apart = Math.min(64, Math.max(8, 60 - (twin.match - 65) * 1.5));

  return (
    // the head stays out of any positioned box: its menu is measured against the tile
    <div className={`relative flex h-full ${h === 1 ? 'gap-5 px-4 pb-4 pt-3.5' : 'flex-col px-5.5 pb-5 pt-3.5'}`}>
      {h > 1 && head}
      <div className={`flex items-center justify-center ${h === 1 ? 'w-37 shrink-0' : 'min-h-0 flex-1'}`}>
        <div role="img" aria-label={`${twin.match}% match`} className={`relative isolate h-21 w-37 shrink-0 ${h === 1 ? '' : 'scale-175'}`}>
          <span className="absolute top-0 h-21 w-21 rounded-full bg-coral mix-blend-screen transition-[left] duration-700" style={{ left: (64 - apart) / 2 }} />
          <span className="absolute top-0 h-21 w-21 rounded-full mix-blend-screen transition-[left,background-color] duration-700" style={{ left: (64 + apart) / 2, backgroundColor: swatch }} />
          <span className="absolute inset-0 flex items-center justify-center text-[18px] font-bold tracking-[-0.02em] text-ground">{twin.match}%</span>
        </div>
      </div>
      <div className={`flex min-w-0 flex-col gap-0.75 ${h === 1 ? 'flex-1' : 'shrink-0'}`}>
        {h === 1 && <div className="mb-auto">{head}</div>}
        <button
          type="button"
          onClick={() => navigate(`/@${twin.username}`, { state: { from: 'home' } })}
          className="no-drag cursor-pointer truncate text-left text-[20px] font-bold leading-[1.25] tracking-[-0.02em] hover:underline"
        >
          You and {twin.username}
        </button>
        <Sub>
          Agree on {twin.agree} of {twin.shared}{media === 'all' ? '' : ` ${PLURAL[media]}`}
        </Sub>
        {(twin.pick || data.length > 1) && (
          <Acts>
            {twin.pick && (
              <button
                type="button"
                {...titled(twin.pick)}
                onClick={() => open(twin.pick!.type, twin.pick!.mediaId)}
                title={`${twin.username} loved ${twin.pick.title}, ★ ${twin.pick.rating}`}
                className={`!shrink min-w-0 truncate ${SMALL}`}
              >
                Loved {twin.pick.title}
              </button>
            )}
            {data.length > 1 && (
              <button
                type="button"
                aria-label="Next twin"
                onClick={() => {
                  setAt(a => (a + 1) % data.length);
                  setAdded(false); // the button belongs to the pick, and the pick just changed
                }}
                className={`flex w-8 items-center justify-center !px-0 ${SMALL}`}
              >
                <ChevronRight size={12} />
              </button>
            )}
            {twin.pick && (
              <button
                type="button"
                aria-pressed={added}
                title={added ? 'On your list' : statusLabel(STATUS.notStarted, twin.pick.type)}
                onClick={() => {
                  const on = !added;
                  setAdded(on);
                  void ctx.shelve(twin.pick!.mediaId, on).catch(() => setAdded(!on));
                }}
                className={`w-8 !px-0 ${SMALL} ${added ? '!border-mint/60 text-mint' : ON_HOVER}`}
              >
                <span aria-hidden>{added ? '✓' : '+'}</span>
                <span className="sr-only">{added ? 'On your list' : statusLabel(STATUS.notStarted, twin.pick.type)}</span>
              </button>
            )}
          </Acts>
        )}
      </div>
    </div>
  );
}
