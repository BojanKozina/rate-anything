import { usePulse } from '@/components/pulse';
import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { CATEGORIES, typeOf } from './homeData';
import type { CategoryKey } from './homeData';
import { BTN, CORAL, MENU, SMALL } from '@/components/controls';
import { CoverTint } from '@/components/coverTint';
import { Heart } from '@/components/icons';
import { StarPicker, Stars } from '@/components/stars';
import { closeOnFocusOut, useMenu } from '@/components/overlay';
import { STATUS, STATUS_META, errText, libraryOwner, setShelfState, statusLabel } from '@/features/library/api';
import { NO_FILTERS, searchCatalog } from '@/features/library/catalogSearch';
import type { CatalogHit } from '@/features/library/catalogSearch';
import { FinishPopup } from '@/features/library/FinishDialog';
import { StatusOptions } from '@/features/library/StatusOptions';
import { titled } from '@/features/library/menuTag';
import type { Finish, LibraryItem, Status } from '@/features/library/api';

function Cover({
  src,
  alt,
  ratio = 'aspect-3/4',
  className = ''
}: {
  src: string | null;
  alt: string;
  ratio?: string;
  className?: string;
}) {
  return src ? (
    <img data-cv src={src} alt="" loading="lazy" className={`${ratio} w-full bg-white/6 object-cover ${className}`} />
  ) : (
    <div data-cv className={`flex ${ratio} w-full items-end bg-white/6 p-2 ${className}`}>
      <span className="line-clamp-2 text-micro font-semibold text-white/55">{alt}</span>
    </div>
  );
}

/** The card's own rating control. Not started cannot be rated — the same rule the
 *  details page enforces, since a rating implies you have started the thing. */
function CardRating({ item, fail }: { item: LibraryItem; fail: (msg: string) => void }) {
  if (item.status === STATUS.notStarted) return <Stars n={item.rating} />;

  async function rate(n: number) {
    try {
      // clicking the star you are on clears the rating
      await setShelfState(libraryOwner(), item.mediaId, { rating: n === item.rating ? null : n });
      fail('');
    } catch {
      fail('Could not save that');
    }
  }

  /* The halves are narrow here, which SC 2.5.8 allows: the details page carries the
     same rating on a bigger control, and a wider box would not fit a 136px card. */
  return (
    // unrated stars wait for the pointer or the keyboard, so a shelf reads as covers
    <span className={`relative z-20 flex items-center transition-opacity ${item.rating ? '' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'}`}>
      <StarPicker value={item.rating} onPick={rate} size={14} box="h-6" />
    </span>
  );
}

/** One title on a shelf: the cover, then its name, status and stars on the page. */
export function ShelfCard({ item }: { item: LibraryItem }) {
  const navigate = useNavigate();
  // not the media id: one title can sit in two rows of a page
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  const heart = usePulse(item.favourited);
  const { trigger, menu, onKeyDown } = useMenu(open, () => setOpen(false));

  const { status } = item;
  const label = statusLabel(status, item.type);

  async function save(patch: Parameters<typeof setShelfState>[2]) {
    setOpen(false);
    try {
      await setShelfState(libraryOwner(), item.mediaId, patch);
      setErr('');
    } catch {
      setErr('Could not save that');
    }
  }
  const [asking, setAsking] = useState(false);
  const pick = (s: Status) => {
    if (s !== STATUS.finished) return void save({ status: s });
    setOpen(false);
    setAsking(true);
  };

  return (
    <article
      {...titled(item)}
      /* isolate keeps the menu's z inside this box, so a card can never paint over
         the sticky filter bar; the open card still rises above its siblings. */
      className={`group relative isolate min-w-0 ${open ? 'z-30' : ''}`}
    >
      <div className="relative transition-transform duration-300 motion-safe:group-hover:-translate-y-1.5">
        <div className="overflow-hidden rounded-control ring-1 ring-white/13">
          <Cover src={item.cover} alt={item.title} ratio={item.type === 'book' ? 'aspect-2/3' : 'aspect-3/4'} />
        </div>
        <button
          type="button"
          aria-pressed={item.favourited}
          aria-label={`${item.favourited ? 'Remove from' : 'Add to'} favourites: ${item.title}`}
          onClick={() => { heart.beat(); void save({ favourited: !item.favourited }); }}
          className="absolute right-2 top-2 z-20 flex h-9 w-9 cursor-pointer items-center justify-center rounded-control bg-ground/80 text-white opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
        >
          <span ref={heart.ref} className="block"><Heart size={18} on={heart.shown} className={heart.shown ? 'text-coral' : ''} /></span>
        </button>
      </div>

      <h3 id={titleId} className="mt-2.5 truncate text-body font-bold" title={item.year ? `${item.title} (${item.year})` : item.title}>
        {item.title}
      </h3>

      <div className="mt-0.5 flex flex-wrap items-center gap-x-2">
        {/* focusout rather than a full-screen scrim: the card lifts on hover, and a
            transform would anchor a fixed overlay to the card instead of the page */}
        <div className="relative" onBlur={closeOnFocusOut(() => setOpen(false))}>
          <button
            ref={trigger}
            type="button"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={`${item.title}: ${label}. Change status`}
            onClick={() => setOpen(o => !o)}
            className="relative z-20 flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap text-meta text-white/70 transition-colors hover:text-white"
          >
            <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: STATUS_META[status].dot }} />
            {label}
          </button>

          {open && (
            <div
              ref={menu}
              role="menu"
              aria-label="Set status"
              onKeyDown={onKeyDown}
              className={`${MENU} bottom-8 left-0 w-fit min-w-57`}
            >
              <StatusOptions value={status} type={item.type} onPick={pick} />
            </div>
          )}
        </div>
        <CardRating item={item} fail={setErr} />
      </div>

      {/* Over the footer row rather than below it, so the card never changes height.
          Only a failure shows: a success is visible in the card itself. */}
      {err && (
        <div className="absolute inset-x-0 bottom-0 z-40 flex h-6 items-center bg-ground">
          <span role="status" className="truncate text-micro text-coral-soft">{err}</span>
        </div>
      )}

      {/* The whole card opens the title, but as a sibling of the other controls rather
          than their parent — nesting one button inside another is invalid. */}
      <button
        type="button"
        aria-labelledby={titleId}
        onClick={() => navigate(`/${item.type}s/${item.mediaId}`)}
        className="absolute inset-0 z-10 cursor-pointer rounded-control"
      />

      {asking && (
        <FinishPopup
          item={item}
          saved={status === STATUS.finished ? { at: item.finishedAt, precision: item.finishedPrecision } : null}
          onClose={() => setAsking(false)}
          rating={item.rating}
          onPick={(finished, stars) => {
            setAsking(false);
            void save({ status: STATUS.finished, finished, ...(stars !== undefined && { rating: stars }) });
          }}
        />
      )}
    </article>
  );
}

/** Something you are in the middle of, as a wide panel in its own cover's colour. */
export function NowPanel({ item }: { item: LibraryItem }) {
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState('');
  const go = () => navigate(`/${item.type}s/${item.mediaId}`);

  async function finish(finished: Finish, stars?: number | null) {
    setAsking(false);
    try {
      await setShelfState(libraryOwner(), item.mediaId, { status: STATUS.finished, finished, ...(stars !== undefined && { rating: stars }) });
    } catch {
      setErr('Could not save that. Try again.');
    }
  }

  return (
    <article {...titled(item)} className="relative flex h-62.5 min-w-0 overflow-hidden rounded-panel only:col-span-full">
      <CoverTint src={item.cover} />
      <button
        type="button"
        onClick={go}
        aria-label={`Open ${item.title}`}
        className="relative h-full w-37.5 shrink-0 cursor-pointer min-[1180px]:w-47"
      >
        <Cover src={item.cover} alt={item.title} ratio="h-full" />
      </button>
      <div className="relative flex min-w-0 flex-1 flex-col gap-2 p-5 min-[1180px]:px-7 min-[1180px]:py-6.5">
        <span className="text-body font-bold text-white/80">{statusLabel(item.status, item.type)} now</span>
        <h3 title={item.title} className="line-clamp-3 break-words text-[28px] font-bold leading-[1.04] tracking-[-0.03em] min-[1180px]:text-[40px]">
          {item.title}
        </h3>
        {err && <p role="alert" className="text-meta font-bold">{err}</p>}
        <div className="mt-auto flex flex-wrap gap-2.5">
          <button type="button" onClick={go} className={`${BTN} h-10 bg-ink text-ground hover:bg-white`}>Open</button>
          <button type="button" onClick={() => setAsking(true)} className={`${BTN} h-10 border border-white/45 hover:border-white`}>
            Mark {statusLabel(STATUS.finished, item.type).toLowerCase()}
          </button>
        </div>
      </div>
      <span aria-hidden className="pointer-events-none absolute inset-0 rounded-panel ring-1 ring-inset ring-white/8" />

      {asking && <FinishPopup item={item} rating={item.rating} onClose={() => setAsking(false)} onPick={(f, stars) => void finish(f, stars)} />}
    </article>
  );
}

/** A shelf with nothing on it: where the covers would stand, and six to start from. */
export function EmptyShelf({ category, onAdd }: { category: CategoryKey; onAdd: () => void }) {
  const navigate = useNavigate();
  const { name, singular, verb: [doing, todo] } = CATEGORIES[category];
  const [picks, setPicks] = useState<CatalogHit[]>([]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    searchCatalog('', { ...NO_FILTERS, type: typeOf(category), status: 'none' }, 6)
      .then(p => alive && setPicks(p.items))
      .catch(() => {}); // only a head start: search is right above it
    return () => {
      alive = false;
    };
  }, [category]);

  async function add(hit: CatalogHit) {
    setSaving(true);
    setErr('');
    try {
      // the shelf change swaps this whole screen for the real shelf
      await setShelfState(libraryOwner(), hit.id, { status: STATUS.notStarted });
    } catch (e) {
      setErr(errText(e, 'Could not add that. Try again.'));
      setSaving(false);
    }
  }

  return (
    <div className="-mt-12">
      <div aria-hidden className="flex h-52.5 items-end gap-3.5 overflow-hidden border-b-3 border-ink/18">
        {[200, 176, 200, 186, 200, 164].map((h, i) => (
          <i key={i} className="w-37.5 rounded-t-control border-2 border-b-0 border-dashed border-ink/16" style={{ height: h }} />
        ))}
      </div>
      <h2 className="mt-10 text-[46px] font-bold leading-[0.98] tracking-[-0.035em]">No {name.toLowerCase()} on your shelf yet</h2>
      <p className="mt-3.5 max-w-160 text-[18px] leading-normal text-ink/62">
        Add anything you’re {doing}, have finished or mean to {todo}. It keeps your status, rating, finish date and review in one place.
      </p>
      <button type="button" onClick={onAdd} className={`${CORAL} mt-5.5 h-10 px-4.5`}>Find a {singular}</button>

      {picks.length > 0 && (
        <>
          <h3 className="mb-6 mt-15 text-[26px] font-bold tracking-[-0.015em]">A few to start your list</h3>
          {err && <p role="alert" className="mb-4 text-body text-coral-soft">{err}</p>}
          <div className="grid grid-cols-6 gap-4 min-[1180px]:gap-6">
            {picks.map(p => (
              <div key={p.id} {...titled({ ...p, mediaId: p.id })} className="min-w-0">
                <button type="button" onClick={() => navigate(`/${category}/${p.id}`)} className="group block w-full cursor-pointer text-left">
                  <Cover src={p.cover} alt={p.title} className="rounded-md ring-1 ring-ink/13 transition-transform duration-300 motion-safe:group-hover:-translate-y-1.5" />
                  <span className="mt-2.5 block truncate text-[15px] font-bold" title={p.title}>{p.title}</span>
                  <span className="mt-0.5 block text-[13px] text-ink/62">{p.releaseDate?.slice(0, 4) ?? 'No year'}</span>
                </button>
                <button type="button" disabled={saving} onClick={() => void add(p)} aria-label={`Add ${p.title}`} className={`${SMALL} mt-3`}>Add</button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
