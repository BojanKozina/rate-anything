import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { supabase } from '@/lib/supabaseClient';
import {
  STATUS,
  STATUS_META,
  STATUS_ORDER,
  statusLabel,
  cacheCover,
  errText,
  fetchGameDetail,
  saveReview,
  setShelfState,
  shelveMedia
} from '@/features/library/api';
import type { Asset, GameDetail, MediaType, Status } from '@/features/library/api';
import { Check, ChevronDown, Close, Heart, Star } from '@/components/icons';
import { DASHED, Picker, activeEdge } from '@/components/controls';
import type { Option } from '@/components/controls';
import { useDialog, useMenu } from '@/components/overlay';
import { useReducedMotion } from '@/components/motion';

// the design shows these two roles only, in this order
const CREDIT_ROLES = ['developer', 'publisher'];
const CORAL =
  'h-10 cursor-pointer rounded-control bg-coral px-[18px] text-body font-bold text-ink-inverse hover:bg-coral-hover';
const PANEL = 'rounded-control border border-white/8 bg-panel/62';
const HEAD = 'text-title font-bold';
// rgba() inside an arbitrary value makes Tailwind drop the rule, so the ring is hex-alpha
const FIELD =
  'bg-sunk text-body text-white outline-none rounded-control border border-sunk ' +
  'transition-[border-color,box-shadow] duration-150 placeholder:text-ink-faint ' +
  'focus:border-coral focus:shadow-ring';
const AVATAR_BG = ['var(--color-gold)', 'var(--color-games)', 'var(--color-coral)', 'var(--color-status-finished)', 'var(--color-books)'];
// only states that say something about having played it belong on a review
const ON_REVIEW: Status[] = [STATUS.inProgress, STATUS.finished, STATUS.gaveUp];
/** Past this many characters a recent-review card clamps instead of growing. */
const LONG = 260;
const RV_SORTS = ['Most recent', 'Highest rated', 'Lowest rated'] as const;
type RvSort = (typeof RV_SORTS)[number];
/** A review body is user text with no spaces guaranteed, so it has to be allowed
 *  to break mid-word; without this one unbroken run widens the whole column. */
const PROSE = '[overflow-wrap:anywhere] whitespace-pre-line';
const TYPE: MediaType = 'game';
type Review = GameDetail['reviews'][number];
/** Own review first, then whatever order the fetch gave (newest first). */
const mineFirst = (userId: string) => (a: Review, b: Review) =>
  Number(b.user_id === userId) - Number(a.user_id === userId);
const SPOILER_BADGE =
  'w-fit rounded-control border border-coral/25 bg-coral/14 px-2 py-0.5 ' +
  'text-micro font-extrabold uppercase tracking-[0.08em] text-coral-soft';

const ROW_H = 86;
const STEP = ROW_H + 10; // row plus gap
const VIEW_H = 3.5 * ROW_H + 3 * 10; // three rows and half of the next

/** A watch URL carries only the id; IGDB supplies the name, stored on the asset. */
const ytId = (url: string) => {
  try {
    return new URL(url).searchParams.get('v') ?? '';
  } catch {
    return '';
  }
};
/** maxresdefault.jpg is 1280x720 and exists far more reliably than the webp copies —
 *  measured across this library's own trailers, webp was a 120x90 grey placeholder for
 *  three of five while every jpg size was real. A sub-720p upload has no maxres at all,
 *  and YouTube signals that two different ways (a clean 404, or that same placeholder at
 *  HTTP 200), so both are handled. The ref matters because a cached image can finish
 *  before React attaches onLoad, which is why the featured slot stayed grey. */
function Thumb({ url, big, className }: { url: string; big?: boolean; className?: string }) {
  const id = ytId(url);
  const [fallen, setFallen] = useState(false);
  useEffect(() => setFallen(false), [id]);

  const verify = (img: HTMLImageElement | null) => {
    if (img && !fallen && img.complete && img.naturalWidth > 0 && img.naturalWidth <= 120) {
      setFallen(true);
    }
  };

  return (
    <img
      ref={verify}
      src={
        fallen
          ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
          : `https://i.ytimg.com/vi/${id}/${big ? 'maxresdefault' : 'mqdefault'}.jpg`
      }
      alt=""
      loading="lazy"
      className={className}
      onError={() => setFallen(true)}
      onLoad={e => verify(e.currentTarget)}
    />
  );
}
const trailerName = (t: Asset, i: number) => t.name || `Trailer ${i + 1}`;

const Stars = ({ n, size }: { n: number; size: number }) => (
  <span role="img" className="flex items-center gap-px" aria-label={`${n} of 5`}>
    {[1, 2, 3, 4, 5].map(i => (
      <Star key={i} size={size} on={i <= n} className={i <= n ? 'text-gold' : 'text-white/40'} />
    ))}
  </span>
);

export default function GameDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const mediaId = Number(id);
  const back = () => navigate('/home', { state: { page: 1 } });

  const [userId, setUserId] = useState('');
  const [game, setGame] = useState<GameDetail | null>(null);
  const [err, setErr] = useState('');
  const [saveErr, setSaveErr] = useState('');
  const [hover, setHover] = useState(0);
  const [composing, setComposing] = useState(false);
  /** The review's own copy of everything. It starts from the shelf but is never
   *  written back to it: a review is what you thought then, not what you think now. */
  const [draft, setDraft] = useState<{
    title: string;
    body: string;
    spoiler: boolean;
    status: Status | null;
    rating: number;
  }>({ title: '', body: '', spoiler: false, status: null, rating: 0 });
  const [draftStar, setDraftStar] = useState(0);
  /** true = just added, false = just removed, null = no toast. */
  const [favNote, setFavNote] = useState<boolean | null>(null);
  const reducedMotion = useReducedMotion();
  const [pop, setPop] = useState(false);
  const favTimer = useRef<number | null>(null);
  const [draftErr, setDraftErr] = useState('');
  const [revealed, setRevealed] = useState<number[]>([]);
  const [flash, setFlash] = useState<number | null>(null);
  const rv = useReviewFilters();
  const [picking, setPicking] = useState(false);
  const composer = useRef<HTMLFormElement>(null);

  const load = useCallback(
    async (uid: string) => {
      try {
        setGame(await fetchGameDetail(mediaId, uid));
      } catch (e) {
        setErr(errText(e, 'Could not load this game.'));
      }
    },
    [mediaId]
  );

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      const u = data.session?.user;
      if (!u) return;
      setUserId(u.id);
      load(u.id);
    });
  }, [load]);

  useEffect(() => {
    if (composing) composer.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [composing]);

  useEffect(() => () => {
    if (favTimer.current) window.clearTimeout(favTimer.current);
  }, []);

  if (err) return <Shell onBack={back}><p className="text-body text-coral-soft">{err}</p></Shell>;
  if (!game) return <Shell onBack={back}><div className="h-40" /></Shell>;

  const myReview = game.reviews.find(r => r.user_id === userId) ?? null;
  const rating = game.mine?.rating ?? 0;
  const cover = (game.mine?.coverAssetId
    ? game.covers.find(c => c.id === game.mine!.coverAssetId)?.path
    : null) ?? game.covers[0]?.path ?? null;
  const credits = CREDIT_ROLES.flatMap(role => game.credits.filter(c => c.role === role));
  const developer = game.credits.find(c => c.role === 'developer')?.name;
  const publisher = game.credits.find(c => c.role === 'publisher')?.name;
  const meta = [game.releaseDate?.slice(0, 4), developer, publisher].filter(Boolean).join(' · ');

  // search results open here before being added, so there may be no shelf row at all
  const shelved = !!game.mine;
  // nothing to say about a game you have not touched yet
  const untouched = !game.mine?.status || game.mine.status === STATUS.notStarted;

  const recent = [...game.reviews].sort(mineFirst(userId)).slice(0, 4);

  /** Clicking a clamped card has to make the full review reachable before it can
   *  scroll to it: clear the filters, raise the limit, un-hide the spoiler. The
   *  row may not be mounted yet, hence the frame-by-frame retry. */
  function goToReview(id: number) {
    rv.reset();
    rv.setLimit(Math.max(rv.limit, game!.reviews.length));
    setRevealed(v => (v.includes(id) ? v : [...v, id]));
    setFlash(id);
    let tries = 0;
    const find = () => {
      const el = document.getElementById(`rv-${id}`);
      if (el) return el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (tries++ < 60) requestAnimationFrame(find);
    };
    requestAnimationFrame(find);
    window.setTimeout(() => setFlash(null), 2400);
  }

  const counts = [5, 4, 3, 2, 1].map(n => game.reviews.filter(r => r.rating === n).length);
  const avg = game.reviews.length
    ? game.reviews.reduce((sum, r) => sum + r.rating, 0) / game.reviews.length
    : 0;

  const openCompose = () => {
    setDraft({
      title: myReview?.title ?? '',
      body: myReview?.body ?? '',
      spoiler: myReview?.spoiler ?? false,
      // an edit reopens what was posted; a new review starts from the shelf
      status: myReview?.progress ?? game.mine?.status ?? null,
      rating: myReview?.rating ?? rating
    });
    setDraftStar(0);
    setComposing(true);
  };

  // optimistic: the control should move under the cursor, not after a round-trip
  const patchMine = async (patch: { status?: Status; rating?: number | null; favourited?: boolean }) => {
    const before = game.mine;
    setSaveErr('');
    setGame({
      ...game,
      mine: {
        status: patch.status ?? before?.status ?? STATUS.notStarted,
        rating:
          patch.status === STATUS.notStarted
            ? 0 // the write drops the score with the status
            : patch.rating === undefined
              ? before?.rating ?? 0
              : patch.rating ?? 0,
        favourited: patch.favourited ?? before?.favourited ?? false,
        coverAssetId: before?.coverAssetId ?? null
      }
    });
    try {
      await setShelfState(userId, mediaId, patch);
      return true;
    } catch (e) {
      setGame({ ...game, mine: before });
      setSaveErr(errText(e, 'Could not save that.'));
      return false;
    }
  };

  async function toggleFav(next: boolean) {
    setPop(true);
    window.setTimeout(() => setPop(false), 220);
    // the upsert creates the row if liking is the first thing you do here
    const ok = await patchMine(game!.mine ? { favourited: next } : { favourited: next, status: STATUS.notStarted });
    if (!ok) return;
    setFavNote(next);
    if (favTimer.current) window.clearTimeout(favTimer.current);
    favTimer.current = window.setTimeout(() => setFavNote(null), 3200);
  }

  async function undoFav() {
    if (favNote === null) return;
    const back = !favNote;
    setFavNote(null);
    if (favTimer.current) window.clearTimeout(favTimer.current);
    await patchMine({ favourited: back });
  }

  const pickRating = (n: number) => patchMine({ rating: n === rating ? null : n });

  async function saveCover(assetId: number | null) {
    const before = game!.mine;
    setPicking(false);
    setSaveErr('');
    setGame({
      ...game!,
      mine: { status: STATUS.notStarted, rating: 0, favourited: false, ...before, coverAssetId: assetId }
    });
    try {
      await setShelfState(userId, mediaId, { cover_asset_id: assetId });
      const chosen = assetId ? game!.covers.find(c => c.id === assetId)?.path : game!.covers[0]?.path;
      cacheCover(mediaId, chosen ?? null); // so the shelf cards agree without a refetch
    } catch (e) {
      setGame({ ...game!, mine: before });
      setSaveErr(errText(e, 'Could not change the cover.'));
    }
  }

  async function addToShelf() {
    setSaveErr('');
    try {
      await shelveMedia(userId, mediaId, STATUS.notStarted);
      await load(userId);
    } catch (e) {
      setSaveErr(errText(e, 'Could not add this game.'));
    }
  }

  async function postReview() {
    if (!draft.rating) return setDraftErr('Pick a star rating for this review first.');
    try {
      await saveReview(userId, mediaId, {
        rating: draft.rating,
        title: draft.title || null,
        body: draft.body || null,
        contains_spoiler: draft.spoiler,
        status: draft.status,
        edited: !!myReview
      });
      setComposing(false);
      setDraftErr('');
      await load(userId);
    } catch (e) {
      setDraftErr(errText(e, 'Could not post that.'));
    }
  }

  return (
    <Shell cover={cover} onBack={back}>
      {/* hero */}
      <section className="relative z-10 flex flex-wrap items-end gap-11">
        <div className="flex w-65 shrink-0 flex-col gap-2.5">
          {cover ? (
            <img src={cover} alt="" className="w-full rounded-control shadow-lifted" />
          ) : (
            <div className="aspect-3/4 w-full rounded-control bg-white/6" />
          )}
          {shelved && game.covers.length > 0 && (
            <button
              type="button"
              onClick={() => setPicking(true)}
              className="flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-control border border-white/16 bg-panel/70 text-meta font-bold backdrop-blur-[10px] hover:bg-raised/90"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <path d="M21 15l-5-5L5 21" />
              </svg>
              Change cover
              {game.covers.length > 1 && <span className="text-white/50">{game.covers.length}</span>}
            </button>
          )}
        </div>
        <div className="flex min-w-80 flex-1 flex-col gap-4">
          <h1 className="text-hero font-extrabold">{game.name}</h1>
          {meta && <div className="text-body text-white/72">{meta}</div>}

          <div className="flex flex-wrap items-baseline gap-2">
            {avg > 0 && (
              <>
                <span className="text-section font-extrabold">{avg.toFixed(1)}</span>
                <Stars n={Math.round(avg)} size={18} />
              </>
            )}
            <span className="text-meta text-ink-muted">
              {game.reviews.length} {game.reviews.length === 1 ? 'review' : 'reviews'} here
              {game.externalRatingCount
                ? ` · ${game.externalRatingCount} ratings on ${game.externalSource ?? 'IGDB'}`
                : ''}
            </span>
          </div>

          {/* action bar */}
          <div className="mt-1.5 flex flex-wrap items-center gap-5 rounded-control border border-white/8 bg-panel/70 p-4 backdrop-blur-[14px]">
            <StatusMenu
              value={game.mine?.status ?? null}
              disabled={!shelved}
              onPick={status => patchMine({ status })}
            />

            <div
              className={`flex shrink-0 items-center gap-2.5 ${composing || untouched ? 'opacity-40' : ''}`}
              title={untouched ? 'Set a status before rating this' : undefined}
            >
              <span className="whitespace-nowrap text-meta text-ink-muted">Your rating</span>
              <div className="flex gap-0.5" onMouseLeave={() => setHover(0)}>
                {[1, 2, 3, 4, 5].map(n => (
                  <button
                    key={n}
                    type="button"
                    disabled={composing || untouched}
                    aria-label={`${n} stars`}
                    onMouseEnter={() => setHover(n)}
                    onClick={() => pickRating(n)}
                    className={`flex h-8 w-[30px] items-center justify-center transition-transform duration-100 not-disabled:cursor-pointer not-disabled:motion-safe:hover:scale-112 disabled:cursor-not-allowed ${
                      n <= (composing || untouched ? rating : hover || rating) ? 'text-gold' : 'text-white/40'
                    }`}
                  >
                    <Star size={24} on={n <= (composing || untouched ? rating : hover || rating)} />
                  </button>
                ))}
              </div>
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-2.5">
              {/* shown before adding too: liking something shelves it as Not started */}
              {(
                <button
                  type="button"
                  aria-pressed={!!game.mine?.favourited}
                  aria-label={game.mine?.favourited ? 'Remove from favourites' : 'Add to favourites'}
                  title={game.mine?.favourited ? 'Remove from favourites' : 'Add to favourites'}
                  onClick={() => toggleFav(!game.mine?.favourited)}
                  className={`flex h-10 w-10 cursor-pointer items-center justify-center rounded-control border transition-colors hover:border-coral hover:text-coral ${
                    game.mine?.favourited
                      ? 'border-coral/50 bg-coral/14 text-coral'
                      : 'border-white/16 text-white/80'
                  }`}
                >
                  <Heart
                    on={game.mine?.favourited}
                    style={{
                      transform: pop && !reducedMotion ? 'scale(1.3)' : 'scale(1)',
                      transition: reducedMotion ? 'none' : 'transform .22s cubic-bezier(.3,1.8,.5,1)'
                    }}
                  />
                </button>
              )}
              {shelved ? (
                <button
                  type="button"
                  onClick={openCompose}
                  disabled={untouched}
                  title={untouched ? 'Set a status before reviewing this' : undefined}
                  className={`${CORAL} whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-coral`}
                >
                  {myReview ? 'Edit review' : 'Write a review'}
                </button>
              ) : (
                <button type="button" onClick={addToShelf} className={`${CORAL} whitespace-nowrap`}>
                  Add game
                </button>
              )}
            </div>
          </div>
          {saveErr && <p className="text-meta text-coral-soft">{saveErr}</p>}
        </div>
      </section>

      {game.trailers.length > 0 && <Trailers list={game.trailers} />}

      {picking && (
        <CoverPicker
          covers={game.covers}
          currentId={game.mine?.coverAssetId ?? game.covers[0]?.id ?? null}
          title={game.name}
          onClose={() => setPicking(false)}
          onSave={saveCover}
        />
      )}

      {/* screenshots — the whole section goes away when there are none */}
      {game.screenshots.length > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className={HEAD}>Screenshots</h2>
          <div className="flex gap-4 overflow-x-auto pb-1.5 [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin">
            {game.screenshots.map(sc => (
              <img
                key={sc.id}
                src={sc.path}
                alt=""
                loading="lazy"
                className="aspect-video w-85 shrink-0 rounded-control border border-white/8 object-cover"
              />
            ))}
          </div>
        </section>
      )}

      <div className="grid items-start gap-12 [grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))]">
        <div className="flex flex-col gap-10">
          <section className="flex flex-col gap-3.5">
            <h2 className={HEAD}>About</h2>
            {game.description && (
              <p className="text-pretty text-body leading-[1.6] text-white/85">{game.description}</p>
            )}
            {game.summary && (
              <p className="text-pretty text-body leading-[1.6] text-white/65">{game.summary}</p>
            )}
            {!game.description && !game.summary && (
              <p className="text-body leading-[1.6] text-white/45">No description on file for this one.</p>
            )}
          </section>

          {game.themes.length > 0 && (
            <section className="flex flex-col gap-3.5">
              <h2 className={HEAD}>Themes</h2>
              <div className="flex flex-col gap-3">
                {game.themes.map(t => (
                  <div key={t.name} className="grid items-center gap-3.5 [grid-template-columns:160px_1fr_44px]">
                    <span className="truncate text-body font-semibold">{t.name}</span>
                    <span className="h-1.5 overflow-hidden rounded-[1px] bg-white/8">
                      <span
                        className="block h-full rounded-[1px] bg-games"
                        style={{ width: `${Math.round(t.accuracy * 100)}%` }}
                      />
                    </span>
                    <span className="text-right text-meta tabular-nums text-ink-muted">
                      {Math.round(t.accuracy * 100)}%
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {credits.length > 0 && (
            <section className="flex flex-col gap-3.5">
              <h2 className={HEAD}>Credits</h2>
              <div className="grid gap-3 [grid-template-columns:repeat(2,minmax(0,1fr))]">
                {credits.map((c, i) => (
                  <div key={`${c.role}-${c.name}-${i}`} className={`${PANEL} flex flex-col gap-1 p-3.5`}>
                    <span className="text-meta font-semibold uppercase tracking-[0.06em] text-ink-muted">
                      {c.role}
                    </span>
                    <span className="text-body font-bold">{c.name}</span>
                  </div>
                ))}
              </div>
              {game.releaseDate && (
                <div className="text-body text-ink-muted">
                  Released{' '}
                  {new Date(game.releaseDate).toLocaleDateString(undefined, {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric'
                  })}
                </div>
              )}
            </section>
          )}
        </div>

        {/* reviews */}
        <section className="flex flex-col gap-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className={HEAD}>Recent reviews</h2>
            <span className="text-body text-ink-muted">
              {game.reviews.length} {game.reviews.length === 1 ? 'review' : 'reviews'}
            </span>
          </div>

          {game.reviews.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {[5, 4, 3, 2, 1].map((n, i) => {
                const pct = Math.round((counts[i] / game.reviews.length) * 100);
                return (
                  <div
                    key={n}
                    className="grid items-center gap-2.5 text-meta text-ink-muted [grid-template-columns:28px_1fr_44px]"
                  >
                    <span className="flex items-center gap-1 tabular-nums">{n}<Star size={11} on className="text-gold" /></span>
                    <span className="h-2 overflow-hidden rounded-[1px] bg-white/8">
                      <span className="block h-full rounded-[1px] bg-gold" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="text-right tabular-nums">{pct}%</span>
                  </div>
                );
              })}
            </div>
          )}

          {game.reviews.length === 0 && !composing && (
            <div className="flex flex-col items-center gap-2 rounded-control border-[1.5px] border-dashed border-white/16 bg-panel/50 px-5 py-8 text-center">
              <span className="text-body font-bold">No reviews yet</span>
              <span className="text-pretty text-body text-ink-muted">
                Played it? Be the first to say what you thought.
              </span>
              {!untouched && (
                <button type="button" onClick={openCompose} className={`${CORAL} mt-1.5`}>
                  Write the first review
                </button>
              )}
            </div>
          )}

          {composing && (
            <form
              ref={composer}
              onSubmit={e => {
                e.preventDefault();
                postReview();
              }}
              className="flex flex-col gap-3 rounded-control border border-coral/35 bg-panel/80 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <span className="text-body font-bold">Your review</span>
                <span className="flex items-center gap-3">
                  <StatusMenu
                    compact
                    options={ON_REVIEW}
                    value={draft.status}
                    onPick={s => setDraft({ ...draft, status: s })}
                  />
                  <span className="flex items-center" onMouseLeave={() => setDraftStar(0)}>
                    {[1, 2, 3, 4, 5].map(n => (
                      <button
                        key={n}
                        type="button"
                        aria-label={`Rate this review ${n} of 5`}
                        onMouseEnter={() => setDraftStar(n)}
                        onClick={() => setDraft({ ...draft, rating: n })}
                        className="-my-1.5 flex h-[25px] w-[25px] cursor-pointer items-center justify-center transition-transform duration-100 motion-safe:hover:scale-115"
                      >
                        <Star
                          size={18}
                          on={n <= (draftStar || draft.rating)}
                          className={n <= (draftStar || draft.rating) ? 'text-gold' : 'text-white/40'}
                        />
                      </button>
                    ))}
                  </span>
                </span>
                <span className="w-full text-micro text-ink-faint">
                  These belong to the review. Your shelf keeps the status and rating you set above.
                </span>
              </div>
              <input
                value={draft.title}
                onChange={e => setDraft({ ...draft, title: e.target.value })}
                placeholder="Title (optional)"
                aria-label="Review title (optional)"
                className={`${FIELD} h-11 px-3`}
              />
              <textarea
                value={draft.body}
                onChange={e => setDraft({ ...draft, body: e.target.value })}
                placeholder="What stuck with you?"
                aria-label="Your review"
                rows={4}
                className={`${FIELD} resize-y p-3 leading-[1.5]`}
              />
              <label className="flex w-fit cursor-pointer select-none items-center gap-2.5 text-meta text-ink-muted">
                <input
                  type="checkbox"
                  checked={draft.spoiler}
                  onChange={e => setDraft({ ...draft, spoiler: e.target.checked })}
                  className="h-4 w-4 cursor-pointer rounded-control accent-coral"
                />
                Contains spoilers
              </label>
              {draftErr && <span className="text-meta text-coral-soft">{draftErr}</span>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setComposing(false);
                    setDraftErr('');
                  }}
                  className="h-10 cursor-pointer rounded-control border border-white/16 px-4 text-body font-semibold hover:bg-white/6"
                >
                  Cancel
                </button>
                <button type="submit" className={CORAL}>
                  Post review
                </button>
              </div>
            </form>
          )}

          {game.reviews.length > 0 && (
            <>
              <div className="flex flex-col gap-3">
                {recent.map(r => (
                  <ReviewCard
                    key={r.id}
                    r={r}
                    type={TYPE}
                    mine={r.user_id === userId}
                    revealed={revealed.includes(r.id)}
                    reveal={() => setRevealed(v => [...v, r.id])}
                    clamp={!r.spoiler && (r.body?.length ?? 0) > LONG}
                    onExpand={() => goToReview(r.id)}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => document.getElementById('all-reviews')?.scrollIntoView({ behavior: 'smooth' })}
                className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-control border border-white/16 bg-panel/70 text-meta font-bold transition-colors hover:border-coral hover:bg-coral/12"
              >
                See all reviews
                <ChevronDown size={14} />
              </button>
            </>
          )}
        </section>
      </div>

      {game.reviews.length > 0 && (
        <AllReviews
          reviews={game.reviews}
          type={TYPE}
          userId={userId}
          revealed={revealed}
          reveal={id => setRevealed(v => (v.includes(id) ? v : [...v, id]))}
          flash={flash}
          state={rv}
        />
      )}

      {/* fixed, so it reads the same wherever the page happens to be scrolled */}
      {favNote !== null && (
        <div
          role="status"
          className="fixed bottom-7 left-1/2 z-[150] flex -translate-x-1/2 items-center gap-3.5 rounded-control border border-white/12 bg-raised py-2.5 pl-4 pr-2.5 shadow-lifted"
        >
          <Heart size={16} on={favNote} className="shrink-0 text-coral" />
          <span className="text-meta font-semibold">
            {game.name} {favNote ? 'added to' : 'removed from'} favourites
          </span>
          <button
            type="button"
            onClick={undoFav}
            className="h-8 shrink-0 cursor-pointer rounded-control bg-white/8 px-3 text-meta font-extrabold text-coral-soft transition-colors hover:bg-white/14"
          >
            Undo
          </button>
        </div>
      )}
    </Shell>
  );
}

/** The bottom section's controls. Lifted out of AllReviews so a recent card can
 *  clear them on its way to a review that a filter would otherwise hide. */
function useReviewFilters() {
  const [rating, set1] = useState('any');
  const [who, set2] = useState('all');
  const [sort, set3] = useState<RvSort>('Most recent');
  const [hide, set4] = useState(false);
  const [limit, setLimit] = useState(10);
  const [openId, setOpenId] = useState<string | null>(null);

  // Each control rewinds the list itself rather than an effect watching them all:
  // the jump from a recent card resets the filters AND raises the limit in one
  // batch, and a watching effect would undo the raise on the very next commit.
  const setRating = (v: string) => { set1(v); setLimit(10); };
  const setWho = (v: string) => { set2(v); setLimit(10); };
  const setSort = (v: RvSort) => { set3(v); setLimit(10); };
  const setHide = (v: boolean) => { set4(v); setLimit(10); };
  const reset = () => {
    setRating('any');
    setWho('all');
    setSort('Most recent');
    setHide(false);
  };
  const narrowed = rating !== 'any' || who !== 'all' || hide;
  return { rating, setRating, who, setWho, sort, setSort, hide, setHide, limit, setLimit, openId, setOpenId, reset, narrowed };
}
type RvState = ReturnType<typeof useReviewFilters>;

function ReviewCard({
  r,
  type,
  mine,
  revealed,
  reveal,
  big,
  clamp,
  onExpand,
  flashing
}: {
  r: Review;
  type: MediaType;
  mine: boolean;
  revealed: boolean;
  reveal: () => void;
  big?: boolean;
  clamp?: boolean;
  onExpand?: () => void;
  flashing?: boolean;
}) {
  const hidden = r.spoiler && !revealed;
  return (
    <article
      id={`rv-${r.id}`}
      onClick={clamp && onExpand ? onExpand : undefined}
      className={`${PANEL} group relative flex scroll-mt-6 flex-col ${big ? 'gap-3.5 p-6' : 'gap-2.5 p-4'} ${
        mine ? '!border-coral/45' : ''
      } ${clamp ? 'cursor-pointer overflow-hidden transition-colors hover:!border-coral/60' : ''}`}
      style={
        flashing
          ? {
              borderColor: 'var(--color-coral)',
              background: 'color-mix(in oklab, var(--color-coral) 8%, transparent)',
              boxShadow: '0 0 0 3px color-mix(in oklab, var(--color-coral) 25%, transparent)',
              transition: 'border-color .4s, background .4s, box-shadow .4s'
            }
          : undefined
      }
    >
      <div className="flex items-center gap-2.5">
        {r.avatar ? (
          <img
            src={r.avatar}
            alt=""
            loading="lazy"
            className={`${big ? 'h-11 w-11' : 'h-8.5 w-8.5'} shrink-0 rounded-control object-cover`}
          />
        ) : (
          <span
            className={`${big ? 'h-11 w-11 text-lead' : 'h-8.5 w-8.5 text-body'} flex shrink-0 items-center justify-center rounded-control font-extrabold text-ink-inverse`}
            style={{ background: AVATAR_BG[r.username.charCodeAt(0) % AVATAR_BG.length] }}
          >
            {r.username[0]?.toUpperCase()}
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-px">
          <span className={`truncate font-bold ${big ? 'text-body' : 'text-body'}`}>{r.username}</span>
          <span className="text-meta text-ink-muted">
            {new Date(r.created_at).toLocaleDateString()}
            {r.progress && ON_REVIEW.includes(r.progress) && (
              <>
                {' · '}
                <span style={{ color: STATUS_META[r.progress].dot }}>{statusLabel(r.progress, type)}</span>
              </>
            )}
            {r.edited && ' · edited'}
          </span>
        </span>
        <Stars n={r.rating} size={big ? 18 : 15} />
      </div>

      {r.spoiler && <span className={SPOILER_BADGE}>Spoiler</span>}
      {hidden ? (
        <button
          type="button"
          onClick={reveal}
          className="cursor-pointer rounded-control border border-dashed border-white/14 px-4 py-5 text-center text-body text-games transition-colors hover:border-white/28 hover:bg-white/4"
        >
          This review contains spoilers. Click to reveal.
        </button>
      ) : (
        <>
          {r.title && <div className={`${PROSE} font-bold ${big ? 'text-lead' : 'text-body'}`}>{r.title}</div>}
          {r.body && (
            <div
              className={`${PROSE} ${
                big ? 'max-w-[78ch] text-body leading-[1.65] text-white/85' : 'text-body leading-[1.55] text-white/82'
              } ${clamp ? 'line-clamp-4' : ''}`}
            >
              {r.body}
            </div>
          )}
        </>
      )}

      {clamp && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 flex h-19 items-end justify-center pb-3"
          style={{ background: 'linear-gradient(transparent, color-mix(in oklab, var(--color-panel) 97%, transparent) 62%)' }}
        >
          <span className="flex items-center gap-1.5 rounded-control bg-coral px-3 py-[7px] text-micro font-extrabold text-ink-inverse opacity-0 transition-all duration-[180ms] group-hover:opacity-100 motion-safe:translate-y-1.5 motion-safe:group-hover:translate-y-0">
            Read the full review
            <ChevronDown size={13} />
          </span>
        </div>
      )}
    </article>
  );
}

function AllReviews({
  reviews,
  type,
  userId,
  revealed,
  reveal,
  flash,
  state
}: {
  reviews: Review[];
  type: MediaType;
  userId: string;
  revealed: number[];
  reveal: (id: number) => void;
  flash: number | null;
  state: RvState;
}) {
  const { rating, who, sort, hide, limit, setLimit, openId, setOpenId, narrowed } = state;
  const sentinel = useRef<HTMLDivElement>(null);

  const byRating = (l: Review[]) => (rating === 'any' ? l : l.filter(r => r.rating === Number(rating)));
  const byWho = (l: Review[]) => (who === 'all' ? l : l.filter(r => r.progress === who));
  // your own review is yours to read: a spoiler filter never hides it
  const bySpoiler = (l: Review[]) => (hide ? l.filter(r => !r.spoiler || r.user_id === userId) : l);

  const filtered = useMemo(() => {
    const list = bySpoiler(byWho(byRating(reviews))).sort(mineFirst(userId));
    if (sort === 'Most recent') return list;
    const dir = sort === 'Highest rated' ? -1 : 1;
    // stable, so equal ratings keep the newest-first order they arrived in
    return [...list].sort((a, b) => (a.rating - b.rating) * dir);
  }, [reviews, rating, who, sort, hide, userId]);

  // re-created on every limit change, so a sentinel still in view fires again —
  // without that the list stalls after one page
  useEffect(() => {
    const el = sentinel.current;
    if (!el || limit >= filtered.length) return;
    const io = new IntersectionObserver(
      es => es[0].isIntersecting && setLimit(Math.min(limit + 10, filtered.length)),
      { rootMargin: '0px 0px 300px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [limit, filtered.length, setLimit]);

  const ratingOptions: Option[] = [
    { value: 'any', label: 'Any', count: bySpoiler(byWho(reviews)).length },
    ...[5, 4, 3, 2, 1].map(n => ({
      value: String(n),
      label: '★'.repeat(n),
      count: bySpoiler(byWho(reviews)).filter(r => r.rating === n).length
    }))
  ];
  const whoOptions: Option[] = [
    { value: 'all', label: 'Everyone', count: bySpoiler(byRating(reviews)).length },
    ...ON_REVIEW.map(st => ({
      value: st,
      label: statusLabel(st, type),
      count: bySpoiler(byRating(reviews)).filter(r => r.progress === st).length
    }))
  ];
  const spoilers = reviews.filter((r: Review) => r.spoiler && r.user_id !== userId).length;
  const shown = filtered.slice(0, limit);

  return (
    <section id="all-reviews" className="flex scroll-mt-6 flex-col gap-5 border-t border-white/10 pt-9">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className={HEAD}>All reviews</h2>
        <span className="text-body text-ink-muted">
          {narrowed ? `${filtered.length} of ${reviews.length}` : `${reviews.length} ${reviews.length === 1 ? 'review' : 'reviews'}`}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <Picker name="Rating" value={rating} options={ratingOptions} active={rating !== 'any'}
                openId={openId} setOpenId={setOpenId} onPick={state.setRating} />
        <Picker name="Reviewer" value={who} options={whoOptions} active={who !== 'all'}
                openId={openId} setOpenId={setOpenId} onPick={state.setWho} />
        <Picker name="Sort" value={sort} options={RV_SORTS.map(v => ({ value: v, label: v }))}
                active={sort !== RV_SORTS[0]}
                openId={openId} setOpenId={setOpenId} onPick={v => state.setSort(v as RvSort)} />
        <label
          className="flex h-10 cursor-pointer items-center gap-2.5 rounded-control border bg-panel/85 px-3.5 text-meta font-semibold transition-colors hover:bg-raised"
          style={activeEdge(hide)}
        >
          <input
            type="checkbox"
            checked={hide}
            onChange={e => state.setHide(e.target.checked)}
            className="h-4 w-4 cursor-pointer accent-coral"
          />
          Hide spoilers
          <span className="text-ink-faint">{spoilers}</span>
        </label>
      </div>

      {shown.length === 0 ? (
        <p className={DASHED}>No reviews match these filters.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {shown.map(r => (
            <ReviewCard
              key={r.id}
              r={r}
              type={type}
              big
              mine={r.user_id === userId}
              revealed={revealed.includes(r.id)}
              reveal={() => reveal(r.id)}
              flashing={flash === r.id}
            />
          ))}
        </div>
      )}

      {limit < filtered.length ? (
        <div ref={sentinel} className="py-2 text-center text-meta text-white/50">
          Loading more reviews…
        </div>
      ) : (
        reviews.length > 10 && (
          <p className="py-2 text-center text-meta text-white/50">
            That’s every review · {filtered.length}
          </p>
        )
      )}
    </section>
  );
}

function Trailers({ list }: { list: Asset[] }) {
  const [featured, setFeatured] = useState(0);
  const [offset, setOffset] = useState(0);
  const [playing, setPlaying] = useState<number | null>(null);
  const reduced = useReducedMotion();

  const paged = list.length > 4;
  const total = list.length * ROW_H + (list.length - 1) * 10;
  const maxOffset = Math.max(0, list.length - 3);
  // the last row ends flush with the bottom instead of over-scrolling
  const shift = paged ? Math.min(offset * STEP, Math.max(0, total - VIEW_H)) : 0;

  // the trap also returns focus to the trailer row that opened it
  const player = useDialog(playing !== null, () => setPlaying(null));

  const Bar = ({ dir }: { dir: -1 | 1 }) => (
    <button
      type="button"
      aria-label={dir < 0 ? 'Scroll up' : 'Scroll down'}
      onClick={() => setOffset(o => Math.min(maxOffset, Math.max(0, o + dir * 2)))}
      className="flex h-[34px] w-full cursor-pointer items-center justify-center rounded-control border border-white/16 bg-panel/70 text-white/70 hover:border-coral hover:bg-coral/12 hover:text-coral"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d={dir < 0 ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
      </svg>
    </button>
  );

  const hero = list[featured];

  return (
    <section className="flex flex-col gap-4">
      <h2 className={HEAD}>
        Trailers <span className="text-body font-normal text-ink-muted">{list.length}</span>
      </h2>

      <div className="grid items-start gap-4 [grid-template-columns:minmax(0,2fr)_minmax(0,1fr)]">
        <button
          type="button"
          onClick={() => setPlaying(featured)}
          className="relative aspect-video w-full cursor-pointer overflow-hidden rounded-control border border-white/8 hover:border-white/30"
        >
          <Thumb url={hero.path} big className="h-full w-full object-cover" />
          <span className="absolute left-1/2 top-1/2 flex h-18 w-18 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-coral shadow-panel">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="var(--color-ink-inverse)"><path d="M8 5v14l11-7z" /></svg>
          </span>
          <span
            className="absolute inset-x-0 bottom-0 flex flex-col items-start gap-1 px-[18px] pb-4 pt-10 text-left"
            style={{ background: 'linear-gradient(transparent, color-mix(in oklab, var(--color-scrim) 75%, transparent))' }}
          >
            <span className="text-lead font-bold">{trailerName(hero, featured)}</span>
            <span className="text-meta text-white/70">YouTube · {featured + 1} of {list.length}</span>
          </span>
        </button>

        <div className="flex flex-col gap-2.5">
          {paged && (offset > 0 ? <Bar dir={-1} /> : <div className="h-[34px] shrink-0" />)}
          <div style={paged ? { height: VIEW_H, overflow: 'hidden' } : undefined}>
            <div
              className="flex flex-col gap-2.5"
              style={{
                transform: `translateY(-${shift}px)`,
                transition: reduced ? 'none' : 'transform .35s cubic-bezier(.2,.7,.2,1)'
              }}
            >
              {list.map((t, i) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFeatured(i)}
                  style={{ height: ROW_H }}
                  className={`flex shrink-0 cursor-pointer items-center gap-3 rounded-control border p-1.5 text-left ${
                    i === featured ? 'border-coral bg-coral/8' : 'border-white/6 hover:bg-white/6'
                  }`}
                >
                  <span className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-control">
                    <Thumb url={t.path} className="h-full w-full object-cover" />
                    <span className="absolute left-1/2 top-1/2 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/60">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="var(--color-ink)"><path d="M8 5v14l11-7z" /></svg>
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body font-bold">{trailerName(t, i)}</span>
                    <span className="block text-meta text-ink-muted">YouTube</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
          {paged && (offset < maxOffset ? <Bar dir={1} /> : <div className="h-[34px] shrink-0" />)}
        </div>
      </div>

      {playing !== null && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/88 p-6"
          onClick={() => setPlaying(null)}
        >
          <div
            ref={player}
            role="dialog"
            aria-modal="true"
            aria-label={trailerName(list[playing], playing)}
            onClick={e => e.stopPropagation()}
            className="flex w-full flex-col gap-3"
            style={{ maxWidth: 'min(1100px, calc((100vh - 140px) * 16 / 9))' }}
          >
            <div className="flex items-center gap-4">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-lead font-bold">{trailerName(list[playing], playing)}</span>
                <span className="block text-meta text-ink-muted">YouTube · {playing + 1} of {list.length}</span>
              </span>
              <button
                type="button"
                onClick={() => setPlaying(null)}
                aria-label="Close"
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/8 text-body hover:bg-white/16"
              >
                <Close size={16} />
              </button>
            </div>
            <iframe
              title={trailerName(list[playing], playing)}
              src={`https://www.youtube-nocookie.com/embed/${ytId(list[playing].path)}?autoplay=1&rel=0`}
              className="aspect-video w-full rounded-control"
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
            />
          </div>
        </div>
      )}
    </section>
  );
}

function CoverPicker({
  covers,
  currentId,
  title,
  onClose,
  onSave
}: {
  covers: Asset[];
  currentId: number | null;
  title: string;
  onClose: () => void;
  onSave: (assetId: number | null) => void;
}) {
  const [pending, setPending] = useState<number | null>(currentId);
  const panel = useDialog(true, onClose);

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-scrim/78 p-6 backdrop-blur-[6px]"
      onClick={onClose}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cover-picker-title"
        onClick={e => e.stopPropagation()}
        className="flex w-full max-w-[820px] flex-col rounded-control border border-white/10 bg-raised shadow-lifted"
        style={{ maxHeight: 'calc(100vh - 48px)' }}
      >
        <div className="flex items-start gap-4 border-b border-white/8 px-6 pb-[18px] pt-[22px]">
          <div className="min-w-0 flex-1">
            <h3 id="cover-picker-title" className="text-title font-bold">Choose a cover</h3>
            <p className="mt-1 text-body text-ink-muted">
              {covers.length > 1
                ? `Every cover saved for ${title}. Only you see the one you pick.`
                : 'No other covers are saved for this game yet.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/8 text-body hover:bg-white/16"
          >
            X
          </button>
        </div>

        <div className="grid gap-[18px] overflow-y-auto px-6 py-5 [grid-template-columns:repeat(auto-fill,minmax(140px,1fr))]">
          {covers.map((c, i) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setPending(c.id)}
              className="relative cursor-pointer text-left"
              style={pending === c.id ? { outline: '2px solid var(--color-coral)', outlineOffset: 3 } : undefined}
            >
              <img src={c.path} alt="" loading="lazy" className="aspect-3/4 w-full rounded-control object-cover" />
              {c.id === currentId && (
                <span className="absolute left-1.5 top-1.5 rounded-control bg-black/75 px-1.5 py-0.5 text-micro font-bold uppercase">
                  Current
                </span>
              )}
              {pending === c.id && (
                <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-coral text-meta font-bold text-ink-inverse">
                  <Check size={14} />
                </span>
              )}
              <span className="mt-2 block truncate text-body font-bold">{c.name || `Cover ${i + 1}`}</span>
              <span className="block text-meta text-ink-muted">{i === 0 ? 'Default' : 'Alternative'}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 border-t border-white/8 px-6 py-4">
          <button
            type="button"
            onClick={() => setPending(covers[0]?.id ?? null)}
            className="cursor-pointer whitespace-nowrap text-meta font-semibold text-ink-muted hover:text-white"
          >
            Reset to default
          </button>
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-[38px] cursor-pointer whitespace-nowrap rounded-control border border-white/16 px-4 text-meta font-semibold hover:bg-white/6"
            >
              Cancel
            </button>
            <button
              type="button"
              // the default cover is stored as null, so a reset clears the column
              onClick={() => onSave(pending === covers[0]?.id ? null : pending)}
              className="h-[38px] cursor-pointer whitespace-nowrap rounded-control bg-coral px-4 text-meta font-extrabold text-ink-inverse hover:bg-coral-hover"
            >
              Use this cover
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatusMenu({
  value,
  onPick,
  disabled,
  options = STATUS_ORDER,
  compact
}: {
  value: Status | null;
  onPick: (s: Status) => void;
  disabled?: boolean;
  options?: Status[];
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);

  // adding is the details page's own button; until then there is no shelf row to set
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const { trigger, menu, onKeyDown } = useMenu(open && !disabled, () => setOpen(false));
  const current = value ? STATUS_META[value] : null;

  return (
    <div className="relative shrink-0">
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        title={disabled ? 'Add this game first' : undefined}
        onClick={() => setOpen(o => !o)}
        className={`flex items-center gap-2.5 rounded-control border border-white/16 bg-white/6 font-bold ${
          compact ? 'h-8 min-w-34 pl-2.5 pr-2 text-micro' : 'h-[38px] min-w-42 pl-3.5 pr-3 text-meta'
        } transition-colors not-disabled:cursor-pointer not-disabled:hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40`}
      >
        <span
          className="h-2 w-2 shrink-0 rounded-control"
          style={{ background: current?.dot ?? 'rgba(255,255,255,.3)' }}
        />
        <span className="mr-auto whitespace-nowrap">{current?.label ?? 'Add to shelf'}</span>
        <svg
          width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"
          className={`shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {open && !disabled && (
        <>
          {/* catches the outside click without stealing focus from anything */}
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            ref={menu}
            role="menu"
            aria-label="Set status"
            onKeyDown={onKeyDown}
            className="absolute left-0 top-11 z-50 flex w-64 flex-col gap-0.5 rounded-control border border-white/12 bg-raised p-1 shadow-panel"
          >
            {options.map(s => {
              const on = s === value;
              return (
                <button
                  key={s}
                  type="button"
                  role="menuitem"
                  data-current={on}
                  aria-current={on}
                  onClick={() => {
                    onPick(s);
                    setOpen(false);
                  }}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-control px-2.5 py-2 text-left text-meta font-semibold hover:bg-white/8 ${
                    on ? 'bg-white/8' : ''
                  }`}
                >
                  <span
                    className="mt-1.5 h-2 w-2 shrink-0 rounded-control"
                    style={{ background: STATUS_META[s].dot }}
                  />
                  <span className="mr-auto">
                    {STATUS_META[s].label}
                    <span className="block text-micro font-normal text-white/55">{STATUS_META[s].help}</span>
                  </span>
                  {on && <Check className="mt-1 shrink-0 text-coral" />}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function Shell({
  cover,
  onBack,
  children
}: {
  cover?: string | null;
  onBack: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="relative min-h-full bg-ground font-['Segoe_UI',system-ui,sans-serif] text-white">
      {cover && (
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-160 overflow-hidden">
          <div
            className="h-full w-full scale-115 opacity-35 blur-[40px] saturate-[1.1]"
            style={{ background: `url(${cover}) center 30% / cover` }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(11,9,9,.2) 0%, rgba(11,9,9,.75) 60%, var(--color-ground) 100%)'
            }}
          />
        </div>
      )}

      {/* The rail is pinned to the scroll viewport, which starts under the 28px title
          bar. A zero-height sticky wrapper keeps it out of the layout flow, so the
          content column stays centred on the full width the way the mock has it. */}
      <div className="sticky top-0 z-20 h-0">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to Games"
          className="group flex h-[calc(100vh-28px)] w-16 cursor-pointer flex-col items-center justify-between border-r border-white/8 bg-raised/72 py-7 text-white/78 backdrop-blur-[14px] transition-[width,background-color,color] motion-reduce:transition-[background-color,color] duration-250 ease-[cubic-bezier(.65,0,.35,1)] hover:w-21 hover:bg-coral/12 hover:text-coral"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M19 12H5M11 18l-6-6 6-6" />
          </svg>
          <span className="whitespace-nowrap text-meta font-bold uppercase tracking-[0.32em] [writing-mode:vertical-rl] [transform:rotate(180deg)]">
            Back to Games
          </span>
          <span className="h-1.5 w-1.5 bg-games transition-colors group-hover:bg-coral" />
        </button>
      </div>

      <div className="relative mx-auto flex max-w-[1240px] flex-col gap-12 pb-24 pl-28 pr-12 pt-14">
        {children}
      </div>
    </div>
  );
}
