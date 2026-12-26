import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { ChevronDown } from '@/components/icons';
import { starFill } from '@/components/stars';
import { useMenu } from '@/components/overlay';
import { STATUS, deleteReview, statusLabel } from '@/features/library/api';
import type { GameDetail, MediaType, Status } from '@/features/library/api';
import { MENU_ROW } from '@/features/library/StatusOptions';
import { Toast } from '@/features/notifications/parts';
import { mute, mutedIds, undoBlock, unmute } from '@/features/profile/safety';
import { ActionMenu, BIN_ICON, BlockDialog, MoreMenu as PersonMenu, PEN_ICON, ReportDialog } from '@/features/profile/safetyUi';
import type { Who } from '@/features/profile/safetyUi';
import { initialOf, swatchOf } from '@/features/profile/data';
import { useLikes } from './likes';
import { DROP, EDGE, Expandable, HEAD } from './parts';

export type Review = GameDetail['reviews'][number];

/** Only states that say something about having played it belong on a review. */
export const ON_REVIEW: Status[] = [STATUS.inProgress, STATUS.finished, STATUS.gaveUp];
const SORTS = ['Most recent', 'Highest rated', 'Lowest rated'] as const;
const HALVES = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const FIRST = 4;
const LINK = 'cursor-pointer text-[14px] font-bold text-ink/62 transition-colors hover:text-ink';

/** "2 October", with the year only when it is not this one. */
const when = (iso: string) => {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' })
  });
};

export function Reviews({
  reviews: all,
  type,
  title,
  userId,
  mediaId,
  more,
  composer,
  onMore,
  onWrite,
  onChanged
}: {
  reviews: Review[];
  type: MediaType;
  /** Named by the back rail of a profile opened from here. */
  title: string;
  userId: string;
  mediaId: number;
  /** There are reviews older than the ones fetched. */
  more: boolean;
  /** The writing form, while it is open. */
  composer: React.ReactNode;
  onMore: () => void;
  /** Null while there is nothing to review yet. */
  onWrite: (() => void) | null;
  /** Something about the list changed on the server: fetch it again. */
  onChanged: () => void;
}) {
  const safety = useReviewSafety(all, userId, mediaId, onChanged);
  // blocked people are already gone (the database hides them); muted ones go here
  const reviews = safety.visible;
  const like = useLikes(all.map(r => r.id));
  const [star, setStar] = useState(0);
  const [hide, setHide] = useState(false);
  const [sort, setSort] = useState<(typeof SORTS)[number]>('Most recent');
  const [limit, setLimit] = useState(FIRST);
  const [revealed, setRevealed] = useState<number[]>([]);

  const list = useMemo(() => {
    const kept = reviews.filter(r => (!star || r.rating === star) && !(hide && r.spoiler && r.user_id !== userId));
    // stable, so equal ratings keep the newest-first order they arrived in
    if (sort === 'Highest rated') return kept.sort((a, b) => b.rating - a.rating);
    if (sort === 'Lowest rated') return kept.sort((a, b) => a.rating - b.rating);
    return kept.sort((a, b) => Number(b.user_id === userId) - Number(a.user_id === userId));
  }, [reviews, star, hide, sort, userId]);

  const counts = HALVES.map(n => reviews.filter(r => r.rating === n).length);
  const top = Math.max(1, ...counts);

  return (
    <section className="min-w-0" aria-label="Reviews">
      <div className="mb-5 flex min-h-10 flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <h2 className={HEAD}>
          Reviews {reviews.length > 0 && <span className="text-ink/62">{reviews.length}{more && '+'}</span>}
        </h2>
        {reviews.length > 0 && (
          <div className="flex items-center gap-[18px]">
            <label className="flex cursor-pointer items-center gap-2.5 text-[14px] font-bold">
              <input type="checkbox" checked={hide} onChange={e => setHide(e.target.checked)} className="ckb" />
              Hide spoilers
            </label>
            <SortMenu value={sort} onPick={setSort} />
          </div>
        )}
      </div>

      {reviews.length > 2 && (
        <div role="group" aria-label="Ratings from people here" className="mb-7.5 flex h-28 max-w-130 gap-1.5">
          {HALVES.map((n, i) => (
            <button
              key={n}
              type="button"
              disabled={!counts[i]}
              aria-pressed={star === n}
              aria-label={`${counts[i]} rated ${n}. Show them`}
              onClick={() => setStar(star === n ? 0 : n)}
              className="group/bar flex h-full flex-1 flex-col justify-end gap-1.5 not-disabled:cursor-pointer"
            >
              <span className="flex min-h-0 flex-1 flex-col justify-end">
                <span
                  className={`rounded-[3px] bg-gold transition-opacity group-hover/bar:brightness-110 ${star && star !== n ? 'opacity-30' : ''}`}
                  style={{ height: counts[i] ? `${(counts[i] / top) * 100}%` : 3 }}
                />
              </span>
              <span className="h-[18px] shrink-0 text-center text-[13px] font-bold">{n % 1 ? '' : n}</span>
            </button>
          ))}
        </div>
      )}

      {composer}

      {list.slice(0, limit).map(r => (
        <ReviewRow
          key={r.id}
          r={r}
          type={type}
          from={title}
          mine={r.user_id === userId}
          hidden={r.spoiler && r.user_id !== userId && !revealed.includes(r.id)}
          reveal={() => setRevealed(v => [...v, r.id])}
          onReport={() => safety.report(r)}
          menu={safety.menu(r, () => onWrite?.())}
          like={like(r.id, r.user_id === userId)}
        />
      ))}

      {!reviews.length && !composer && (
        <div className="flex flex-col items-start">
          <b className="text-[20px]">No reviews yet</b>
          <p className="mb-[18px] mt-2 text-[16px] text-ink/62">Nobody here has written about this one. You could be first.</p>
          {onWrite && <button type="button" onClick={onWrite} className={EDGE}>Write a review</button>}
        </div>
      )}
      {reviews.length > 0 && !list.length && (
        <p className="text-[16px] text-ink/62">No reviews match that. Try another star or show spoilers.</p>
      )}
      {safety.hidden > 0 && (
        <p className="py-3 text-[13px] text-ink/50">
          {safety.hidden} {safety.hidden === 1 ? 'review' : 'reviews'} hidden from people you muted or blocked
        </p>
      )}
      {(limit < list.length || more) && (
        <button
          type="button"
          onClick={() => {
            if (limit >= list.length) onMore();
            setLimit(limit + 10);
          }}
          className={`${EDGE} mt-2`}
        >
          Show more reviews
        </button>
      )}
      {safety.overlays}
    </section>
  );
}

function SortMenu({ value, onPick }: { value: (typeof SORTS)[number]; onPick: (v: (typeof SORTS)[number]) => void }) {
  const [open, setOpen] = useState(false);
  const { trigger, menu, onKeyDown } = useMenu(open, () => setOpen(false));
  return (
    <div className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Sort: ${value}`}
        onClick={() => setOpen(o => !o)}
        className={`${EDGE} px-3.5`}
      >
        {value} <ChevronDown size={12} />
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label="Sort reviews" onKeyDown={onKeyDown} className={`${DROP} right-0`}>
          {SORTS.map(s => (
            <button
              key={s}
              type="button"
              role="menuitemradio"
              aria-checked={s === value}
              data-current={s === value}
              onClick={() => {
                onPick(s);
                setOpen(false);
              }}
              className={`${MENU_ROW} ${s === value ? 'bg-ink/8' : ''}`}
            >
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Solid gold only: an earned half is written ½, and nothing stands in for the rest. */
const Earned = ({ n }: { n: number }) => (
  <span role="img" aria-label={`${n} out of 5`} className="whitespace-nowrap text-[16px] tracking-[0.12em] text-gold">
    {[1, 2, 3, 4, 5].map(i => ({ 1: '★', 0.5: '½' })[starFill(n, i)] ?? '').join('')}
  </span>
);

function ReviewRow({ r, type, from, mine, hidden, reveal, onReport, menu, like }: {
  r: Review;
  type: MediaType;
  from: string;
  mine: boolean;
  hidden: boolean;
  reveal: () => void;
  onReport: () => void;
  /** Report, mute and block, or edit and delete your own. */
  menu: React.ReactNode;
  like: React.ReactNode;
}) {
  const navigate = useNavigate();
  // the profile's back rail names this page and returns to it
  const openProfile = () => navigate(`/@${r.username}`, { state: { from } });
  return (
    <article
      id={`rv-${r.id}`}
      aria-label={`Review by ${r.username}`}
      className="group/rv grid grid-cols-[44px_minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-t border-ink/10 py-6"
    >
      <button type="button" onClick={openProfile} aria-label={`Open @${r.username}’s profile`} className="h-11 w-11 cursor-pointer">
        {r.avatar ? (
          <img src={r.avatar} alt="" loading="lazy" className="h-full w-full rounded-full object-cover" />
        ) : (
          <span
            className="flex h-full items-center justify-center rounded-full text-[15px] font-bold text-[#151213]"
            style={{ background: swatchOf(r.username, null)[2] }}
          >
            {initialOf(r.username)}
          </span>
        )}
      </button>
      <span className="min-w-0">
        <button type="button" onClick={openProfile} className="block max-w-full cursor-pointer truncate text-[16px] font-bold hover:text-coral">
          {r.username}
        </button>
        <span className="text-[14px] text-ink/62">
          {when(r.created_at)}
          {r.progress && ON_REVIEW.includes(r.progress) && `, ${statusLabel(r.progress, type).toLowerCase()}`}
          {r.edited && ', edited'}
        </span>
      </span>
      <span className="flex items-center gap-[18px] self-start">
        {/* the mute and block menu waits for the pointer or the keyboard */}
        <span className="opacity-0 transition-opacity focus-within:opacity-100 group-hover/rv:opacity-100">{menu}</span>
        <Earned n={r.rating} />
        {!mine && (
          <button type="button" onClick={onReport} aria-label={`Report ${r.username}’s review`} className={LINK}>Report</button>
        )}
      </span>
      <div className="col-start-2 col-end-4 mt-1.5 max-w-160 text-[16px] leading-[1.6] text-ink/82">
        {hidden ? (
          <button type="button" onClick={reveal} className={`${EDGE} h-8 rounded-control !px-[13px] text-[13px]`}>
            Has spoilers. Show it
          </button>
        ) : (
          <Expandable lines={6} className="whitespace-pre-line [overflow-wrap:anywhere]">
            {r.title && <b className="text-ink">{r.title} </b>}
            {r.body}
          </Expandable>
        )}
        {!hidden && like}
      </div>
    </article>
  );
}

/**
 * Report, mute and block on someone else's review; edit and delete on your own.
 * Delete waits out its Undo before it reaches the server, and still goes through if
 * the page is left first.
 */
function useReviewSafety(all: Review[], userId: string, mediaId: number, onChanged: () => void) {
  const [muted, setMuted] = useState<ReadonlySet<string>>(new Set());
  /** People muted or blocked from this list since it loaded. */
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [dialog, setDialog] = useState<{ kind: 'block' | 'report'; who: Who; review: number } | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<(() => void) | null>(null);

  useEffect(() => {
    mutedIds().then(setMuted).catch(() => {});
  }, []);
  useEffect(() => () => {
    clearTimeout(timer.current);
    pending.current?.(); // leaving inside the Undo window is not an undo
  }, []);

  const hideWho = (id: string, on: boolean) =>
    setGone(g => {
      const next = new Set(g);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const offer = (text: string, undo: () => void, after?: () => void) => {
    clearTimeout(timer.current);
    pending.current?.();
    pending.current = after ?? null;
    setToast({ text, undo: () => { clearTimeout(timer.current); pending.current = null; setToast(null); undo(); } });
    timer.current = setTimeout(() => {
      setToast(null);
      const run = pending.current;
      pending.current = null;
      run?.();
    }, 4500);
  };

  const visible = all.filter(r => r.user_id === userId ? !deleting : !muted.has(r.user_id) && !gone.has(r.user_id));
  const hidden = all.filter(r => r.user_id !== userId && (muted.has(r.user_id) || gone.has(r.user_id))).length;

  const menu = (r: Review, onEdit: () => void) => {
    if (r.user_id === userId) {
      return (
        <ActionMenu
          small
          label="More for your review"
          items={[
            { label: 'Edit review', icon: PEN_ICON, onPick: onEdit },
            {
              label: 'Delete review', icon: BIN_ICON, danger: true,
              onPick: () => {
                setDeleting(true);
                offer('Review deleted', () => setDeleting(false), () =>
                  void deleteReview(userId, mediaId).then(gone => {
                    if (!gone) {
                      setDeleting(false);
                      setToast({ text: 'A removed review can’t be deleted. You can edit it instead.' });
                    }
                    onChanged();
                  }).catch(() => setDeleting(false)));
              }
            }
          ]}
        />
      );
    }
    const who: Who = { id: r.user_id, username: r.username, colour: null, photo: r.avatar };
    return (
      <PersonMenu
        small
        review
        who={who}
        muted={false}
        onReport={() => setDialog({ kind: 'report', who, review: r.id })}
        onBlock={() => setDialog({ kind: 'block', who, review: r.id })}
        onMute={() => {
          hideWho(who.id, true);
          mute(who.id)
            .then(() => offer(`${who.username} muted`, () => { hideWho(who.id, false); void unmute(who.id); }))
            .catch(() => hideWho(who.id, false));
        }}
      />
    );
  };

  const overlays = (
    <>
      {dialog?.kind === 'block' && (
        <BlockDialog
          who={dialog.who}
          friends={false}
          onClose={() => setDialog(null)}
          onDone={() => {
            const w = dialog.who;
            setDialog(null);
            hideWho(w.id, true);
            offer(`${w.username} blocked`, () => { hideWho(w.id, false); void undoBlock(w.id).then(onChanged); });
          }}
        />
      )}
      {dialog?.kind === 'report' && (
        <ReportDialog
          who={dialog.who}
          review={dialog.review}
          blocked={false}
          onClose={() => setDialog(null)}
          onBlocked={() => hideWho(dialog.who.id, true)}
        />
      )}
      {toast && createPortal(<Toast text={toast.text} onUndo={toast.undo} ms={4500} onClose={() => setToast(null)} />, document.body)}
    </>
  );

  const report = (r: Review) =>
    setDialog({ kind: 'report', who: { id: r.user_id, username: r.username, colour: null, photo: r.avatar }, review: r.id });

  return { visible, hidden, menu, report, overlays };
}

