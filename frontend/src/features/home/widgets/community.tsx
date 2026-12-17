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
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ChevronLeft, ChevronRight, Flame, People, Star } from '@/components/icons';
import { openAdd } from '@/app/layout/LiquidAdd';
import { errText } from '@/features/library/api';
import { swatchOf } from '@/features/profile/data';
import { cachedRemote, fetchHotTakes, fetchPicks, fetchTwins, picksKey, takesKey, twinsKey } from './data';
import type { HotTake, Pick, Twin } from './data';
import {
  BacklogButton,
  Blank,
  Count,
  Cover,
  EmptyState,
  Head,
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

function PickCard({
  pick,
  compact,
  onOpen,
  shelved,
  onShelve
}: {
  pick: Pick;
  compact?: boolean;
  onOpen: () => void;
  shelved: boolean;
  onShelve: () => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <button
        type="button"
        onClick={onOpen}
        className="no-drag shrink-0 cursor-pointer"
      >
        <Cover
          src={pick.cover}
          alt={pick.title}
          className={`${compact ? 'h-[82px] w-[62px]' : 'w-[clamp(84px,10.5cqw,128px)]'} rounded-card aspect-3/4`}
        />
      </button>

      <div className={`flex min-w-0 flex-1 flex-col ${compact ? 'gap-0.5' : 'gap-1.5'}`}>
        <span className={`truncate font-extrabold ${compact ? 'text-micro' : 'text-meta'}`}>
          <span style={{ color: `rgb(var(--media-${pick.type}, 255 255 255))` }}>{TYPE_LABEL[pick.type]}</span>
          <span className="text-white/55"> · </span>
          <span style={{ color: 'var(--color-mint)' }}>{pick.match}% match</span>
        </span>
        <button
          type="button"
          onClick={onOpen}
          title={pick.title}
          className={`no-drag cursor-pointer truncate text-left font-extrabold hover:underline ${compact ? 'text-meta' : 'text-body'}`}
        >
          {pick.title}
        </button>
        {compact ? (
          <div className="flex items-center gap-2 pt-0.5">
            <BacklogButton on={shelved} onToggle={onShelve} />
            <span className="min-w-0 truncate text-micro text-white/65">{pick.reason}</span>
          </div>
        ) : (
          <>
            <span className="truncate text-meta text-white/65">{pick.reason}</span>
            <div className="pt-1">
              <BacklogButton on={shelved} onToggle={onShelve} large />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function Because({ ctx, media, onMedia, h }: WidgetProps) {
  const [at, setAt] = useState(0);
  const open = useOpenItem();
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

  const body = () => {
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
    if (busy && !data.length) return <Blank>Finding things you’ll like…</Blank>;
    if (!data.length) {
  
    return (
        <EmptyState
          icon={<Star size={15} />}
          tint="color-mix(in oklab, var(--color-mint) 14%, transparent)"
          ink="var(--color-mint)"
          title={filtered ? `No ${PLURAL[kind]} to suggest yet` : 'Nothing like it yet'}
        >
          {/* There is a ★5 here — it is named in the header — so asking the user to
              rate one was telling them to do what they had done. */}
          {filtered
            ? `Rate a few more ${PLURAL[kind]} ★5 and picks will show up here.`
            : `Nothing close enough to ${seed?.title ?? 'it'} turned up yet.`}
        </EmptyState>
      );
    }


    return (
      <div className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fit,minmax(215px,1fr))] content-center gap-3.5 overflow-hidden">
        {data.map(p => (
          <PickCard
            key={p.mediaId}
            pick={p}
            compact={h === 1}
            onOpen={() => open(p.type, p.mediaId)}
            shelved={added.has(p.mediaId)}
            onShelve={() => void toggle(p)}
          />
        ))}
      </div>
    );
  };

  return (
    <Pad>
      <Head
        title={filtered ? `${TYPE_LABEL[kind]}s for you` : 'Because you liked…'}
        media={media}
        onMedia={onMedia}
      >
        {/* the seed only means anything on All media: filtered, the cards are the best
            of that kind across every ★5 the user has, not one seed's three */}
        {!filtered && seed && (
          <span className="flex min-w-0 items-center gap-1.5">
            <Cover src={seed.cover} alt={seed.title} className="h-[21px] w-4 shrink-0 rounded-[3px]" />
            <span className="min-w-0 truncate text-meta font-extrabold">{seed.title}</span>
            <span className="shrink-0 text-meta text-amber">★ 5</span>
          </span>
        )}
        <span className="flex-1" />
        {!filtered && ordered.length > 1 && (
          <button
            type="button"
            onClick={() => setAt(a => (a + 1) % ordered.length)}
            className="no-drag h-[26px] shrink-0 cursor-pointer rounded-control bg-white/6 px-2.5 text-micro font-extrabold transition-colors hover:bg-white/12"
          >
            Another
          </button>
        )}
      </Head>
      {body()}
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
