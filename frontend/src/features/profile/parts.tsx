/**
 * The pieces the profile is built from: the avatar, the stats strip, Top 4, the
 * three tabs and the empty states.
 *
 * Split from the page because the page is about which of them to show — mine or
 * theirs, locked or open, editing or not — and that decision is hard to read with
 * six hundred lines of markup inside it.
 */
import { useEffect, useRef, useState } from 'react';
import { Plus, Star } from '@/components/icons';
import { Cover, SOLID } from '@/components/controls';
import type { MediaType } from '@/features/library/api';
import { ago } from '@/features/home/widgets/stats';
import { initialOf, splitLine, swatchOf } from './data';
import type { Event, OwnReview, Shelf, Stat } from './data';
import type { Status } from '@/features/library/shelf';
import type { Fav } from './api';

/** [type, column heading, what one of them is called, its colour] */
export const KINDS = [
  ['game', 'Games', 'game', 'var(--color-games)'],
  ['movie', 'Movies', 'movie', 'var(--color-movies)'],
  ['book', 'Books', 'book', 'var(--color-books)']
] as const satisfies readonly (readonly [MediaType, string, string, string])[];

const kindOf = (t: MediaType) => KINDS.find(k => k[0] === t)!;

const DASH = 'rounded-panel border-[1.5px] border-dashed border-white/12';

/**
  * The square. A photo if there is one, else the handle's own colour and its first
  * letter — never a grey silhouette, which is what every profile would be today.
  *
  * Rounded like a review's avatar rather than a circle, and by the same proportion
  * at every size: 4px on a 120px square reads as a hard corner.
  */
export function Avatar({
  name, photo, colour, size
}: {
  name: string;
  photo: string | null;
  colour: string | null;
  size: number;
}) {
  const sw = swatchOf(name, colour);
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center font-extrabold text-ink-inverse"
      style={{
        width: size, height: size, fontSize: Math.round(size * 0.4),
        borderRadius: Math.max(4, Math.round(size * 0.085)),
        background: photo ? `url(${photo}) center/cover no-repeat, var(--color-raised)` : sw[2],
      }}
    >
      {photo ? '' : initialOf(name)}
    </span>
  );
}

/** ★ 4.5, or nothing at all for an unrated row. */
export const Stars = ({ n }: { n: number | null }) =>
  n ? (
    <span className="inline-flex shrink-0 items-center gap-1 font-bold text-gold">
      <Star size={11} on />
      {n}
    </span>
  ) : null;

// ------------------------------------------------------------------------ stats

export function Stats({ cells, dim }: { cells: Stat[]; dim: boolean }) {
  return (
    <div
      className="flex flex-wrap gap-x-7 gap-y-2 text-body text-white/55 transition-opacity duration-200"
      style={{ opacity: dim ? 0.35 : 1 }}
    >
      {cells.map(c => (
        <span key={c.label} className="whitespace-nowrap">
          <span
            className="font-bold [font-variant-numeric:tabular-nums]"
            style={{ color: c.n === '0' || c.n === '–' ? 'rgba(255,255,255,.45)' : c.tint || '#fff' }}
          >
            {c.n}
          </span>{' '}
          {c.label}
        </span>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------------ top 4

/** The hairline under every section heading on this page. */
const RULE = 'flex items-baseline justify-between border-b border-white/10 pb-2.5';

const COVER =
  'w-full cursor-pointer overflow-hidden rounded-[4px] outline outline-1 outline-white/10 ' +
  'transition-[outline-color,transform] hover:-translate-y-[3px] hover:outline-coral';

/**
 * Four favourites per medium, shown as covers with their titles.
 *
 * Only the slots that are filled, plus one invitation to fill the next: twelve
 * dashed boxes read as a form to fill in rather than as somebody's shelf.
 */
export function Top4({
  favs, username, onOpen, onPick, onDrop
}: {
  favs: Fav[];
  username: string;
  onOpen: (type: MediaType, mediaId: number) => void;
  /** Absent on somebody else's profile, where an empty slot is just a gap. */
  onPick?: (kind: MediaType, slot: number) => void;
  onDrop?: (kind: MediaType, slot: number) => void;
}) {
  const head = (
    <div className={RULE}>
      <h2 className="text-title font-extrabold">Top 4</h2>
    </div>
  );

  if (!favs.length && !onPick) {
    return (
      <section className="flex flex-col gap-4.5">
        {head}
        <p className="text-body text-white/55">@{username} hasn’t picked any favourites yet.</p>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4.5">
      {head}
      <div className="grid gap-7 md:grid-cols-3">
        {KINDS.map(([kind, label, one, colour]) => {
          const picked = favs.filter(f => f.kind === kind).sort((a, b) => a.slot - b.slot);
          // one invitation, at the end of what is already there
          const next = onPick && picked.length < 4 ? picked.length : null;
          if (!picked.length && next === null) return null;
          return (
            <div key={kind} className="flex flex-col gap-2.5">
              <span className="flex items-center gap-2 text-micro font-extrabold " style={{ color: colour }}>
                <span className="h-2 w-2 rounded-[2px]" style={{ background: colour }} />
                {label}
              </span>
              <div className="grid grid-cols-4 gap-2">
                {picked.map(fav => (
                  <span key={fav.slot} className="relative flex min-w-0 flex-col">
                    <button type="button" onClick={() => onOpen(kind, fav.mediaId)} title={fav.title} className={COVER}>
                      <Cover src={fav.cover} alt={fav.title} className="aspect-3/4 w-full" />
                    </button>
                    <span className="mt-1.5 line-clamp-2 text-micro leading-snug text-white/70">{fav.title}</span>
                    {onDrop && (
                      <button
                        type="button"
                        onClick={() => onDrop(kind, fav.slot)}
                        aria-label={`Remove ${fav.title} from Top 4`}
                        className="absolute -right-2 -top-2 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-white/24 bg-[#2A2224] text-micro font-extrabold shadow-card hover:border-coral hover:bg-coral hover:text-ink-inverse"
                      >
                        ✕
                      </button>
                    )}
                  </span>
                ))}
                {next !== null && (
                  <button
                    type="button"
                    onClick={() => onPick!(kind, next)}
                    aria-label={`Pick a favourite ${one}`}
                    className="flex aspect-3/4 cursor-pointer flex-col items-center justify-center gap-1 rounded-[4px] border-[1.5px] border-dashed border-white/16 text-micro font-bold text-white/45 transition-colors hover:border-coral hover:text-white/80"
                  >
                    <Plus size={16} />
                    Pick
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ empty state

export function Empty({
  icon, title, body, action, onAction
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className={`${DASH} flex flex-col items-center gap-2.5 px-6 py-12 text-center`}>
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-coral/14 text-coral-soft">{icon}</span>
      <span className="text-lead font-extrabold">{title}</span>
      <span className="max-w-100 text-body text-white/65">{body}</span>
      {action && (
        <button type="button" onClick={onAction} className={`${SOLID} mt-1`}>
          {action}
        </button>
      )}
    </div>
  );
}

// --------------------------------------------------------------------- activity

const PAGE = 20;

/** Newest first, twenty at a time: a long-standing account has thousands of these. */
export function Activity({
  events, mine, username, onOpen
}: {
  events: Event[];
  mine: boolean;
  username: string;
  onOpen: (type: MediaType, mediaId: number) => void;
}) {
  const [shown, setShown] = useState(PAGE);
  const end = useRef<HTMLDivElement>(null);
  const more = shown < events.length;

  useEffect(() => setShown(PAGE), [events]);

  useEffect(() => {
    const el = end.current;
    if (!el || !more) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setShown(n => n + PAGE));
    io.observe(el);
    return () => io.disconnect();
  }, [more, shown]);

  const who = mine ? 'You' : `@${username}`;

  return (
    <div className="flex flex-col">
      {events.slice(0, shown).map(e => {
        const [, , one, colour] = kindOf(e.type);
        return (
          <div key={e.key} className="flex items-start gap-3.5 border-b border-white/8 py-4">
            <button
              type="button"
              onClick={() => onOpen(e.type, e.mediaId)}
              aria-label={e.title}
              className="w-10.5 shrink-0 cursor-pointer overflow-hidden rounded-[4px]"
            >
              <Cover src={e.cover} alt={e.title} className="aspect-3/4 w-full" />
            </button>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-body text-white/75">
                {who} {e.verb}{' '}
                <button
                  type="button"
                  onClick={() => onOpen(e.type, e.mediaId)}
                  className="cursor-pointer font-extrabold text-white hover:text-coral"
                >
                  {e.title}
                </button>{' '}
                <Stars n={e.rating} />
              </span>
              {e.quote && <span className="text-body italic text-white/85">“{e.quote}”</span>}
              <span className="text-meta text-white/55">
                <span className="font-bold capitalize" style={{ color: colour }}>{one}</span> · {ago(e.at)}
              </span>
            </div>
          </div>
        );
      })}
      {more && <div ref={end} className="h-10" aria-hidden />}
    </div>
  );
}

// ---------------------------------------------------------------------- reviews

const REVIEWS = 6;

export function Reviews({ reviews, onOpen }: { reviews: OwnReview[]; onOpen: (type: MediaType, mediaId: number) => void }) {
  const [shown, setShown] = useState(REVIEWS);
  useEffect(() => setShown(REVIEWS), [reviews]);

  return (
    <>
      <div className="flex flex-col">
        {reviews.slice(0, shown).map(r => (
          <button
            key={`${r.mediaId}:${r.createdAt}`}
            type="button"
            onClick={() => onOpen(r.type, r.mediaId)}
            className="flex cursor-pointer gap-5 border-b border-white/8 py-6 text-left transition-colors hover:bg-white/3"
          >
            <Cover src={r.cover} alt={r.title} className="aspect-3/4 w-18 shrink-0 rounded-[4px]" />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-3">
                <span className="text-title font-extrabold">{r.title}</span>
                <Stars n={r.rating} />
              </span>
              {r.body && <span className="mt-2 block max-w-[60ch] text-body text-white/78">{r.body}</span>}
              <span className="mt-2 block text-meta text-white/50">{ago(r.createdAt)}</span>
            </span>
          </button>
        ))}
      </div>
      {shown < reviews.length && <More onClick={() => setShown(n => n + REVIEWS)}>Show older reviews</More>}
    </>
  );
}

/** The full-width way to ask for more of a long list. */
export function More({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-6 w-full cursor-pointer rounded-card border border-white/12 py-3 text-body font-bold text-white/70 transition-colors hover:border-white/30 hover:text-white"
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------- shelves

/**
 * The five shelves, each wearing four of its own covers, and openable.
 *
 * A card opens the shelf in place, under the row it was clicked in.
 */
export function ShelfCards({
  shelves, mine, onOpen
}: {
  shelves: Shelf[];
  mine: boolean;
  onOpen: (type: MediaType, mediaId: number) => void;
}) {
  const [open, setOpen] = useState<Status | null>(null);
  useEffect(() => setOpen(null), [shelves]);
  const shown = shelves.find(s => s.status === open);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {shelves.map(s => (
          <button
            key={s.status}
            type="button"
            aria-expanded={open === s.status}
            onClick={() => setOpen(o => (o === s.status ? null : s.status))}
            disabled={!s.n}
            className={`flex flex-col gap-3.5 rounded-panel border p-4 text-left transition-colors ${
              open === s.status ? 'border-coral bg-white/4' : 'border-white/10'
            } ${s.n ? 'cursor-pointer hover:border-coral' : 'opacity-60'}`}
          >
            {/* four slots whether or not the shelf fills them, so the cards line up */}
            <span className="grid grid-cols-4 gap-1">
              {[0, 1, 2, 3].map(i =>
                s.items[i] ? (
                  <Cover key={i} src={s.items[i].cover} alt={s.items[i].title} className="aspect-3/4 w-full rounded-[2px]" />
                ) : (
                  <span key={i} className="aspect-3/4 w-full rounded-[2px] bg-white/4" />
                )
              )}
            </span>
            <span className="flex items-baseline justify-between gap-2">
              <span className="text-lead font-extrabold">{s.label}</span>
              <span
                className="text-body font-bold [font-variant-numeric:tabular-nums]"
                style={{ color: s.n ? 'rgba(255,255,255,.6)' : 'rgba(255,255,255,.35)' }}
              >
                {s.n}
              </span>
            </span>
            <span className="-mt-2 text-meta text-white/45">
              {splitLine(s) || (mine && s.status === 'not_started' ? 'Add things you want to try' : 'Nothing yet')}
            </span>
          </button>
        ))}
      </div>

      {shown && (
        <section className="flex flex-col gap-4">
          <div className={RULE}>
            <h3 className="text-lead font-extrabold">{shown.label}</h3>
            <button type="button" onClick={() => setOpen(null)} className="cursor-pointer text-meta text-white/50 hover:text-white">
              Close
            </button>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-x-4 gap-y-5">
            {shown.items.map(i => (
              <span key={i.mediaId} className="flex min-w-0 flex-col">
                <button type="button" onClick={() => onOpen(i.type, i.mediaId)} title={i.title} className={COVER}>
                  <Cover src={i.cover} alt={i.title} className="aspect-3/4 w-full" />
                </button>
                <span className="mt-2 line-clamp-2 text-meta leading-snug text-white/75">{i.title}</span>
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
