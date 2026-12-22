import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { PageLoader, Skeleton } from '@/components/Skeleton';
import { useLocation, useNavigate, useParams } from 'react-router';
import { supabase } from '@/lib/supabaseClient';
import {
  CREDIT_ROLES,
  STATUS,
  STATUS_META,
  STATUS_ORDER,
  cacheCover,
  castPhoto,
  detailError,
  errText,
  fetchGameDetail,
  finishedLabel,
  openSeriesBook,
  releaseState,
  removeFromLibrary,
  REVIEW_PAGE,
  shelfWrite,
  saveReview,
  deleteReview,
  enrichThinCatalogDetail,
  setShelfState,
  shelveMedia,
  statusLabel
} from '@/features/library/api';
import { BODY_MAX, TITLE_MAX, over, overflowNote } from '@/features/library/review';
import { StatusOptions } from '@/features/library/StatusOptions';
import { CATS } from '@/features/home/homeData';
import type { Asset, Finish, GameDetail, MediaType, ShelfPatch, Status } from '@/features/library/api';
import { Check, ChevronDown, Close, Heart, Play, Star } from '@/components/icons';
import { StarPicker, Stars } from '@/components/stars';
import { DASHED, MENU, Picker, Spinner, TOAST, UNDO, activeEdge } from '@/components/controls';
import type { Option } from '@/components/controls';
import { useDialog, useMenu } from '@/components/overlay';
import { useReducedMotion } from '@/components/motion';
import { NotFound, ServerError } from '@/components/errors/pages';
import { createPortal } from 'react-dom';
import { Toast } from '@/features/notifications/parts';
import { mute, mutedIds, undoBlock, unmute } from '@/features/profile/safety';
import { ActionMenu, BIN_ICON, BlockDialog, MoreMenu as PersonMenu, PEN_ICON, ReportDialog } from '@/features/profile/safetyUi';
import type { Who } from '@/features/profile/safetyUi';

/** Shown when a catalog row predates external_source being stored. */
const SOURCE_LABEL: Record<MediaType, string> = { game: 'IGDB', movie: 'TMDb', book: 'Hardcover' };
/** Fewer than this and the source's score says more about who voted than about the title. */
const MIN_RATINGS = 10;
/** A frame grabbed from the thing itself, whatever the thing is. */
const SHOTS_LABEL: Record<MediaType, string> = { game: 'Screenshots', movie: 'Stills', book: 'Images' };
/** Opens the nudge to write the first review, so it has to match the medium. */
const DID_IT: Record<MediaType, string> = { game: 'Played it?', movie: 'Seen it?', book: 'Read it?' };
/** Above this many names, "Full cast" is offered: fewer than this fits one row on
 *  any sane width, so the toggle would reveal nothing. */
const CAST_PREVIEW = 8;
const CORAL =
  'h-10 cursor-pointer rounded-control bg-coral px-[18px] text-body font-bold text-ink-inverse hover:bg-coral-hover';
const PANEL = 'rounded-control border border-white/8 bg-panel/62';
const HEAD = 'text-title font-bold';
// rgba() inside an arbitrary value makes Tailwind drop the rule, so the ring is hex-alpha
const FIELD =
  'bg-sunk text-body text-white outline-none rounded-control border border-line ' +
  'transition-[border-color,box-shadow] duration-150 placeholder:text-ink-faint ' +
  'focus:border-coral focus:shadow-ring';
const AVATAR_BG = ['var(--color-gold)', 'var(--color-games)', 'var(--color-coral)', 'var(--color-status-finished)', 'var(--color-books)'];
// only states that say something about having played it belong on a review
const ON_REVIEW: Status[] = [STATUS.inProgress, STATUS.finished, STATUS.gaveUp];
const RV_SORTS = ['Most recent', 'Highest rated', 'Lowest rated'] as const;
type RvSort = (typeof RV_SORTS)[number];
/** A review body is user text with no spaces guaranteed, so it has to be allowed
 *  to break mid-word; without this one unbroken run widens the whole column. */
const PROSE = '[overflow-wrap:anywhere] whitespace-pre-line';
type Review = GameDetail['reviews'][number];
/** Own review first, then whatever order the fetch gave (newest first). */
const mineFirst = (userId: string) => (a: Review, b: Review) =>
  Number(b.user_id === userId) - Number(a.user_id === userId);
const SPOILER_BADGE =
  'w-fit rounded-control border border-coral/25 bg-coral/14 px-2 py-0.5 ' +
  'text-micro font-extrabold text-coral-soft';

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

/** One page for every medium: the catalog row, the shelf row and the review list are
 *  the same shape whatever it is. `type` only picks the wording and the credit roles. */
const MISSING = 'missing';

export default function MediaDetailsPage({ type }: { type: MediaType }) {
  // Keyed on the id: the series strip moves between books on the same route, and a
  // page carried over would show the last book while writing to the next one.
  const { id } = useParams();
  return <Details key={id} type={type} />;
}

function Details({ type }: { type: MediaType }) {
  const TYPE = type;
  // the design shows these two roles only, in this order
  const ROLES = CREDIT_ROLES[type];
  const ACCENT = `var(--color-${type}s)`;
  const { id } = useParams();
  const navigate = useNavigate();
  const mediaId = Number(id);
  // page 0 is the greeting; the category pages follow CATS in order. Whoever opened
  // this page can say which one to go back to — a widget on the greeting sends 0 —
  // and without that the item's own category is the best guess.
  const opener = useLocation().state as {
    page?: number;
    profile?: string;
    repost?: boolean;
    discover?: boolean;
    discoverPath?: string;
    discoverState?: {
      filter?: 'all' | MediaType;
      view?: 'constellation' | 'map';
      selectedId?: number | null;
      tvSeedId?: number | null;
      tvBand?: number;
      tvChannel?: number;
      tvDrawer?: boolean;
    };
  } | null;
  const from = opener?.page;
  /** The handle whose profile this was opened from, if it was. */
  const fromProfile = opener?.profile;
  const fromDiscover = Boolean(opener?.discover);
  // One expression for both, or the rail can name a page it will not open: `from` may
  // be any page, not only the greeting, and the item's own category is just the guess
  // for when nobody said.
  const page = from ?? CATS.indexOf(`${type}s` as (typeof CATS)[number]) + 1;
  const backTo = fromProfile
    ? 'profile'
    : fromDiscover
      ? (opener?.discoverPath === '/discover/tv' ? 'taste tv' : 'discover')
      : page === 0
        ? 'home'
        : CATS[page - 1];
  const back = () =>
    fromProfile
      ? navigate(-1)
      : fromDiscover
        ? navigate(opener?.discoverPath || '/discover', { state: opener?.discoverState })
        : navigate('/home', { state: { page } });

  const [userId, setUserId] = useState('');
  const [muted, setMuted] = useState<ReadonlySet<string>>(new Set());
  const [game, setGame] = useState<GameDetail | null>(null);
  const [err, setErr] = useState('');
  const [saveErr, setSaveErr] = useState('');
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
  /** true = just added, false = just removed, null = no toast. */
  const [favNote, setFavNote] = useState<boolean | null>(null);
  const reducedMotion = useReducedMotion();
  const [pop, setPop] = useState(false);
  const favTimer = useRef<number | null>(null);
  /** Set when hearting an unshelved game had to create the shelf row, so Undo can
   *  take it back out instead of leaving a Not started game nobody added. */
  const addedByHeart = useRef(false);
  const [draftErr, setDraftErr] = useState('');
  const [revealed, setRevealed] = useState<number[]>([]);
  const rv = useReviewFilters();
  const [picking, setPicking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const composer = useRef<HTMLFormElement>(null);

  /** How many reviews the last fetch asked for. A ref, so the reloads after posting
   *  or removing keep whatever the reader has already pulled in. */
  const reviewCap = useRef(REVIEW_PAGE);
  const loadReq = useRef(0);

  /** Fills what the catalog is missing from the source, then swaps the fuller title in. */
  const enrich = useCallback(
    (detail: GameDetail, uid: string, wantCovers = false) => {
      const reqId = loadReq.current;
      void enrichThinCatalogDetail(type, detail, wantCovers)
        .then(updated => (updated ? fetchGameDetail(mediaId, uid, reviewCap.current) : null))
        .then(full => {
          if (full && reqId === loadReq.current) setGame(full);
        })
        .catch(() => {});
    },
    [mediaId, type]
  );

  const load = useCallback(
    async (uid: string) => {
      const reqId = ++loadReq.current;
      try {
        // a non-number id is a broken link, not a server fault
        if (!Number.isInteger(mediaId)) return setErr(MISSING);
        const detail = await fetchGameDetail(mediaId, uid, reviewCap.current);
        if (reqId !== loadReq.current) return false;
        setGame(detail);
        setErr('');
        // seeded titles lack credits/cast: show what we have now, swap in the upstream fill after
        enrich(detail, uid);
        return true;
      } catch (e) {
        if (reqId !== loadReq.current) return false;
        // .single() with no row: the title does not exist
        setErr((e as { code?: string })?.code === 'PGRST116' ? MISSING : errText(e, `Could not load this ${type}.`));
        return false;
      }
    },
    [mediaId, type, enrich]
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

  // "Edit and repost" from a removed-review notice: the editor opens once your
  // review has loaded, with the spoiler box already ticked
  const reposting = useRef(!!opener?.repost);
  const ownReview = game?.reviews.find(r => r.user_id === userId) ?? null;
  useEffect(() => {
    if (!reposting.current || !ownReview) return;
    reposting.current = false;
    setDraft({
      title: ownReview.title ?? '', body: ownReview.body ?? '', spoiler: true,
      status: ownReview.progress ?? game?.mine?.status ?? null, rating: ownReview.rating
    });
    setComposing(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownReview]);

  useEffect(() => {
    mutedIds().then(setMuted).catch(() => {});
  }, []);

  if (err === MISSING) return <NotFound />;
  if (err && !game) return <ServerError onRetry={async () => !!userId && !!(await load(userId))} />;
  // An empty box for the second the fetch takes reads as a page that has broken, not
  // one that is working. Same shell, so the back arrow is there throughout.
  if (!game)
    return (
      <Shell type={type} to={backTo} onBack={back}>
        <HereTitle.Provider value="">
          <PageLoader loading skeleton={<MediaSkeleton />} cell={PAGE_CELL} onTimeout={() => setErr('Timed out')} />
        </HereTitle.Provider>
      </Shell>
    );

  const myReview = game.reviews.find(r => r.user_id === userId) ?? null;
  const rating = game.mine?.rating ?? 0;
  const cover = (game.mine?.coverAssetId
    ? game.covers.find(c => c.id === game.mine!.coverAssetId)?.path
    : null) ?? game.covers[0]?.path ?? null;
  const credits = ROLES.flatMap((role, idx) =>
    game.credits.filter(c => c.role === role).slice(0, idx === 1 ? 2 : 3)
  );
  const madeBy = game.credits.find(c => c.role === ROLES[0])?.name;
  const releasedBy = game.credits.find(c => c.role === ROLES[1])?.name;
  const meta = [game.releaseDate?.slice(0, 4), madeBy, releasedBy].filter(Boolean).join(' · ');
  const out = releaseState(game.releaseDate);

  // search results open here before being added, so there may be no shelf row at all
  const shelved = !!game.mine;
  /** Nothing to shelve until it exists. A row that is already on a shelf keeps every
   *  control it had: dates move, and stranding somebody's row because a provider
   *  pushed a release back would be worse than the thing this prevents. */
  const shelvable = out.released || shelved;
  // nothing to say about a game you have not touched yet
  const untouched = !game.mine?.status || game.mine.status === STATUS.notStarted;
  const tooLong = !!over(draft.title, TITLE_MAX) || !!over(draft.body, BODY_MAX);

  // exclude muted reviewers from the summary average, histogram, and recent cards
  const shownReviews = game.reviews.filter(r => r.user_id === userId || !muted.has(r.user_id));
  const recent = [...shownReviews].sort(mineFirst(userId)).slice(0, 4);
  // a trailer whose URL carries no YouTube id would render an empty black player
  const playable = game.trailers.filter(t => ytId(t.path));

  const counts = [5, 4, 3, 2, 1].map(
    n => shownReviews.filter(r => Math.round(r.rating) === n).length
  );
  const avg = shownReviews.length
    ? shownReviews.reduce((sum, r) => sum + r.rating, 0) / shownReviews.length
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
    setComposing(true);
  };


  // optimistic: the control should move under the cursor, not after a round-trip
  const patchMine = async (patch: ShelfPatch) => {
    const before = game.mine;
    setSaveErr('');
    // The finish date has rules of its own — kept, cleared or stamped — so ask the
    // same pure function the write uses rather than guess them a second time here.
    const wrote = shelfWrite(
      patch,
      before ? { status: before.status, finishedAt: before.finishedAt } : null,
      new Date().toISOString()
    );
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
        coverAssetId: before?.coverAssetId ?? null,
        // Left out of the write means the date did not move, so neither does it here.
        // Collapsing absent to null wiped the date off the button on every rating.
        finishedAt: wrote.finished_at === undefined ? before?.finishedAt ?? null : wrote.finished_at,
        finishedPrecision:
          wrote.finished_precision === undefined ? before?.finishedPrecision ?? null : wrote.finished_precision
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
    const fresh = !game!.mine;
    if (fresh && !shelvable) return; // a heart is the other way onto a shelf
    const ok = await patchMine(fresh ? { favourited: next, status: STATUS.notStarted } : { favourited: next });
    if (!ok) return;
    addedByHeart.current = fresh;
    setFavNote(next);
    if (favTimer.current) window.clearTimeout(favTimer.current);
    favTimer.current = window.setTimeout(() => setFavNote(null), 3200);
  }

  async function undoFav() {
    if (favNote === null) return;
    const back = !favNote;
    setFavNote(null);
    if (favTimer.current) window.clearTimeout(favTimer.current);
    // Undoing the click that shelved the game takes the row with it. Nothing else can
    // be lost here: a game added seconds ago has no review.
    if (addedByHeart.current) {
      addedByHeart.current = false;
      return removeGame();
    }
    await patchMine({ favourited: back });
  }

  const pickRating = (n: number) => patchMine({ rating: n === rating ? null : n });

  async function saveCover(assetId: number | null) {
    const before = game!.mine;
    setPicking(false);
    setSaveErr('');
    setGame({
      ...game!,
      mine: {
        status: STATUS.notStarted,
        rating: 0,
        favourited: false,
        finishedAt: null,
        finishedPrecision: null,
        ...before,
        coverAssetId: assetId
      }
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
    if (!shelvable) return;
    setSaveErr('');
    try {
      await shelveMedia(userId, mediaId, STATUS.notStarted);
      await load(userId);
    } catch (e) {
      setSaveErr(errText(e, `Could not add this ${type}.`));
    }
  }

  /** Reload rather than patch `mine` to null: the review list has to lose the
   *  removed review too, and `load` already fetches both. */
  async function removeGame() {
    setConfirming(false);
    setSaveErr('');
    try {
      await removeFromLibrary(userId, mediaId);
      await load(userId);
    } catch (e) {
      setSaveErr(errText(e, `Could not remove this ${type}.`));
    }
  }

  async function loadOlderReviews() {
    reviewCap.current += REVIEW_PAGE;
    await load(userId);
  }

  async function postReview() {
    if (!draft.rating) return setDraftErr('Pick a star rating for this review first.');
    // The disabled button is a hint, not a rule: Enter in the title field submits the
    // form without the pointer ever going near it.
    const long = overflowNote(draft.title, TITLE_MAX, 'title') || overflowNote(draft.body, BODY_MAX, 'review');
    if (long) return setDraftErr(long);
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
    <Shell cover={cover} type={type} to={backTo} onBack={back}>
      <HereTitle.Provider value={game.name}>
      <PageLoader loading={false} skeleton={<MediaSkeleton />} cell={PAGE_CELL}>
      {/* hero */}
      {/* z-50, not z-10: the action bar below uses backdrop-filter, which opens a
          stacking context, and the finish-date panel is tall enough to overlap the
          sections after this one. */}
      <section className="relative z-50 flex flex-wrap items-end gap-11">
        <div className="flex w-65 shrink-0 flex-col gap-2.5">
          {cover ? (
            <img src={cover} alt="" className="w-full rounded-control shadow-lifted" />
          ) : (
            <div className="aspect-3/4 w-full rounded-control bg-white/6" />
          )}
          {shelved && game.covers.length > 0 && (
            <button
              type="button"
              onClick={() => { setPicking(true); if (userId) enrich(game, userId, true); }}
              className="flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-control border border-white/16 bg-panel/70 text-meta font-bold backdrop-blur-[10px] hover:bg-raised/90"
            >
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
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
          {game.seriesName && (
            <div className="-mt-2 text-body text-white/72">
              {game.seriesPosition ? <span className="font-bold">#{game.seriesPosition}</span> : 'Part of'}
              {game.seriesPosition && game.seriesCount ? ` of ${game.seriesCount}` : ''} in{' '}
              <span className="font-bold">{game.seriesName}</span>
            </div>
          )}
          {(meta || !out.released) && (
            <div className="flex flex-wrap items-center gap-2.5 text-body text-white/72">
              {!out.released && (
                <span
                  className="rounded-control px-2 py-0.5 text-meta font-bold text-ink-inverse"
                  style={{ background: 'var(--color-gold)' }}
                >
                  {out.label}
                </span>
              )}
              {meta && <span>{meta}</span>}
            </div>
          )}

          <div className="flex flex-wrap items-baseline gap-2">
            {avg > 0 && (
              <>
                <span className="text-section font-extrabold">{avg.toFixed(1)}</span>
                <Stars n={Math.round(avg * 2) / 2} size={18} />
              </>
            )}
            <span className="text-meta text-ink-muted">
              {game.reviews.length} {game.reviews.length === 1 ? 'review' : 'reviews'} here
              {game.externalRating !== null && (game.externalRatingCount ?? 0) >= MIN_RATINGS
                ? ` · ${SOURCE_LABEL[type]} ${Math.round(game.externalRating)}/100 from ${game.externalRatingCount!.toLocaleString('en-US')} ratings`
                : ''}
            </span>
          </div>

          {/* action bar */}
          <div className="mt-1.5 flex flex-wrap items-center gap-5 rounded-control border border-white/8 bg-panel/70 p-4 backdrop-blur-[14px]">
            <StatusMenu
              askFinish
              type={type}
              value={game.mine?.status ?? null}
              finished={
                game.mine?.status === STATUS.finished
                  ? { at: game.mine.finishedAt, precision: game.mine.finishedPrecision }
                  : null
              }
              releasedOn={game.releaseDate}
              disabled={!shelved}
              onPick={(status, finished) => patchMine({ status, finished })}
            />

            <div
              className={`flex shrink-0 items-center gap-2.5 ${composing || untouched ? 'opacity-40' : ''}`}
              title={untouched ? 'Set a status before rating this' : undefined}
            >
              <span className="whitespace-nowrap text-meta text-ink-muted">Your rating</span>
              <StarPicker
                value={rating}
                onPick={pickRating}
                size={24}
                box="h-10"
                disabled={composing || untouched}
              />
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
                  disabled={!shelvable}
                  className={`flex h-10 w-10 items-center justify-center rounded-control border transition-colors not-disabled:cursor-pointer not-disabled:hover:border-coral not-disabled:hover:text-coral disabled:cursor-not-allowed disabled:opacity-40 ${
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
              {shelved && <MoreMenu onRemove={() => setConfirming(true)} />}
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
                <button
                  type="button"
                  onClick={addToShelf}
                  disabled={!shelvable}
                  title={shelvable ? undefined : `${out.label} — there is no ${type} to shelve yet`}
                  className={`${CORAL} whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-coral`}
                >
                  {shelvable ? `Add ${type}` : out.label}
                </button>
              )}
            </div>
          </div>
          {saveErr && <p className="text-meta text-coral-soft">{saveErr}</p>}
          {detailError(mediaId) && (
            <p className="text-meta text-coral-soft">
              Some details could not be saved, so parts of this page may be missing.
              Re-open it from the add sheet to try again.
            </p>
          )}
        </div>
      </section>

      {game.series.length > 1 && (
        <Series list={game.series} name={game.seriesName} here={game.externalId} />
      )}

      {game.cast.length > 0 && <Cast list={game.cast} />}

      {playable.length > 0 && <Trailers list={playable} />}

      {picking && (
        <CoverPicker
          covers={game.covers}
          currentId={game.mine?.coverAssetId ?? game.covers[0]?.id ?? null}
          title={game.name}
          onClose={() => setPicking(false)}
          onSave={saveCover}
        />
      )}

      {confirming && (
        <ConfirmRemove
          title={game.name}
          hasReview={!!myReview}
          onCancel={() => setConfirming(false)}
          onConfirm={removeGame}
        />
      )}

      {/* screenshots — the whole section goes away when there are none */}
      {game.screenshots.length > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className={HEAD}>{SHOTS_LABEL[type]}</h2>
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
                        className="block h-full rounded-[1px]"
                        style={{ width: `${Math.round(t.accuracy * 100)}%`, background: ACCENT }}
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
                    <span className="text-meta font-semibold text-ink-muted">
                      {c.role}
                    </span>
                    <span className="text-body font-bold">{c.name}</span>
                  </div>
                ))}
              </div>
              {game.releaseDate && (
                <div className="text-body text-ink-muted">
                  Released{' '}
                  {/* the import stores 1 January when only the year is known */}
                  {game.releaseDate.endsWith('-01-01') ? game.releaseDate.slice(0, 4) : new Date(game.releaseDate).toLocaleDateString(undefined, {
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
              {shownReviews.length} {shownReviews.length === 1 ? 'review' : 'reviews'}
            </span>
          </div>

          {shownReviews.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {[5, 4, 3, 2, 1].map((n, i) => {
                const pct = Math.round((counts[i] / shownReviews.length) * 100);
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

          {shownReviews.length === 0 && !composing && (
            <div className="flex flex-col items-center gap-2 rounded-control border-[1.5px] border-dashed border-white/16 bg-panel/50 px-5 py-8 text-center">
              <span className="text-body font-bold">No reviews yet</span>
              <span className="text-pretty text-body text-ink-muted">
                {DID_IT[type]} Be the first to say what you thought.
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
                    type={type}
                    options={ON_REVIEW}
                    value={draft.status}
                    onPick={s => setDraft({ ...draft, status: s })}
                  />
                  <span className="-my-1.5 flex items-center py-1.5">
                    <StarPicker
                      value={draft.rating}
                      onPick={(n: number) => setDraft({ ...draft, rating: n })}
                      size={18}
                      box="h-8"
                    />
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
                aria-describedby="rv-title-count rv-title-error"
                aria-invalid={!!over(draft.title, TITLE_MAX)}
                className={`${FIELD} h-11 px-3 ${over(draft.title, TITLE_MAX) ? '!border-coral-soft' : ''}`}
              />
              <Limit id="rv-title" value={draft.title} max={TITLE_MAX} what="title" />
              <textarea
                value={draft.body}
                onChange={e => setDraft({ ...draft, body: e.target.value })}
                placeholder="What stuck with you?"
                aria-label="Your review"
                rows={4}
                aria-describedby="rv-body-count rv-body-error"
                aria-invalid={!!over(draft.body, BODY_MAX)}
                className={`${FIELD} resize-y p-3 leading-[1.5] ${
                  over(draft.body, BODY_MAX) ? '!border-coral-soft' : ''
                }`}
              />
              <Limit id="rv-body" value={draft.body} max={BODY_MAX} what="review" />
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
                <button
                  type="submit"
                  disabled={tooLong}
                  title={tooLong ? 'Trim it under the limit first' : undefined}
                  className={`${CORAL} disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-coral`}
                >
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
          more={game.moreReviews}
          onMore={loadOlderReviews}
          state={rv}
          mediaId={mediaId}
          onEdit={openCompose}
          onChanged={() => void load(userId)}
        />
      )}

      {/* fixed, so it reads the same wherever the page happens to be scrolled */}
      {favNote !== null && (
        <div
          role="status"
          className={TOAST}
        >
          <Heart size={16} on={favNote} className="shrink-0 text-coral" />
          <span>
            {game.name} {favNote ? 'added to' : 'removed from'} favourites
          </span>
          <button
            type="button"
            onClick={undoFav}
            className={UNDO}
          >
            Undo
          </button>
        </div>
      )}
      </PageLoader>
      </HereTitle.Provider>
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

/**
 * Clamps a body and offers to open it where it stands, rather than letting one very
 * long review own the page. Measured, not counted from the character length: the same
 * text is four lines beside the cover and twenty across the full width, so only the
 * element itself knows whether it overflowed.
 */
/**
 * The soft half of a length limit: the field keeps taking what you type, and this
 * says how much of it will not post. Quiet until the end is in sight — a counter
 * sitting at 0 / 8000 is noise on a box most people put two sentences in — then gold,
 * then coral with a count of what has to go.
 *
 * Sits under the field rather than inside it: the body is resizable, and a counter
 * absolutely positioned in its corner follows the drag handle around.
 */
function Limit({ id, value, max, what }: { id: string; value: string; max: number; what: string }) {
  const used = [...value].length;
  const past = over(value, max);
  const note = overflowNote(value, max, what);
  // three quarters in, which is where a limit stops being trivia and starts being
  // information. Always visible once over, obviously.
  if (used < max * 0.75) return null;

  return (
    <div className="-mt-1 flex flex-col gap-1">
      <span
        id={`${id}-count`}
        className={`self-end text-micro font-bold tabular-nums ${past ? 'text-coral-soft' : 'text-gold'}`}
      >
        {past ? `-${past.toLocaleString()}` : `${used.toLocaleString()} / ${max.toLocaleString()}`}
      </span>
      {/* polite, not assertive: this fires on a keystroke and must not interrupt
          what a screen reader is already reading back */}
      <span id={`${id}-error`} role="status" aria-live="polite" className="text-meta text-coral-soft">
        {note}
      </span>
    </div>
  );
}

function Expandable({
  lines,
  className,
  children
}: {
  lines: number;
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // Sticky: open, the clamp is gone and the element fits by definition, and a plain
    // reading would take away the control that closes it again.
    const check = () => setOver(was => was || el.scrollHeight > el.clientHeight + 1);
    check();
    // A narrower column turns four lines into nine, so re-measure when the width moves
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <>
      <div
        ref={box}
        className={className}
        // Inline rather than line-clamp-N: the count is a prop, and Tailwind only
        // emits the classes it can read as literals in the source.
        style={
          open
            ? undefined
            : {
                display: '-webkit-box',
                WebkitBoxOrient: 'vertical',
                WebkitLineClamp: String(lines),
                overflow: 'hidden'
              }
        }
      >
        {children}
      </div>

      {over && (
        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          aria-expanded={open}
          className="flex cursor-pointer items-center justify-center gap-1 self-center rounded-control px-3 py-1 text-meta font-bold text-ink-muted transition-colors hover:bg-white/6 hover:text-ink"
        >
          {open ? 'Show less' : 'Show more'}
          <ChevronDown size={13} className={open ? 'rotate-180' : ''} />
        </button>
      )}
    </>
  );
}

function ReviewCard({
  r,
  type,
  mine,
  revealed,
  reveal,
  big,
  menu
}: {
  r: Review;
  type: MediaType;
  mine: boolean;
  revealed: boolean;
  reveal: () => void;
  big?: boolean;
  /** The ⋯ at the far right: report, mute and block, or edit and delete your own. */
  menu?: React.ReactNode;
}) {
  const navigate = useNavigate();
  const hidden = r.spoiler && !revealed;
  /** Whoever wrote a review has a profile, and the name is how you get to it. */
  const from = useContext(HereTitle);
  // the profile's back rail names this page and returns to it
  const openProfile = () => navigate(`/@${r.username}`, { state: { from } });
  return (
    <article
      id={`rv-${r.id}`}
      aria-label={`Review by ${r.username}`}
      className={`${PANEL} relative flex scroll-mt-6 flex-col ${big ? 'gap-3.5 p-6' : 'gap-2.5 p-4'} ${
        mine ? '!border-coral/45' : ''
      }`}
    >
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={openProfile}
          aria-label={`Open @${r.username}’s profile`}
          className="shrink-0 cursor-pointer"
        >
          {r.avatar ? (
            <img
              src={r.avatar}
              alt=""
              loading="lazy"
              className={`${big ? 'h-11 w-11' : 'h-8.5 w-8.5'} rounded-control object-cover`}
            />
          ) : (
            <span
              className={`${big ? 'h-11 w-11 text-lead' : 'h-8.5 w-8.5 text-body'} flex items-center justify-center rounded-control font-extrabold text-ink-inverse`}
              style={{ background: AVATAR_BG[r.username.charCodeAt(0) % AVATAR_BG.length] }}
            >
              {r.username[0]?.toUpperCase()}
            </span>
          )}
        </button>
        <span className="flex min-w-0 flex-1 flex-col gap-px">
          <button type="button" onClick={openProfile} className="cursor-pointer truncate text-left text-body font-bold hover:text-coral">
            {r.username}
          </button>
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
        {menu && <span className="-mr-1 ml-1.5">{menu}</span>}
      </div>

      {r.spoiler && <span className={SPOILER_BADGE}>Spoiler</span>}
      {hidden ? (
        <button
          type="button"
          onClick={reveal}
          style={{ color: `var(--color-${type}s)` }}
          className="cursor-pointer rounded-control border border-dashed border-white/14 px-4 py-5 text-center text-body transition-colors hover:border-white/28 hover:bg-white/4"
        >
          This review contains spoilers. Click to reveal.
        </button>
      ) : (
        <>
          {r.title && <div className={`${PROSE} font-bold ${big ? 'text-lead' : 'text-body'}`}>{r.title}</div>}
          {r.body && (
            <Expandable
              lines={big ? 10 : 4}
              className={`${PROSE} ${
                big ? 'max-w-[78ch] text-body leading-[1.65] text-white/85' : 'text-body leading-[1.55] text-white/82'
              }`}
            >
              {r.body}
            </Expandable>
          )}
        </>
      )}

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
  const [toast, setToast] = useState<{ text: string; undo: () => void } | null>(null);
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
  const offer = (text: string, undo: () => void, ms = 4500, after?: () => void) => {
    clearTimeout(timer.current);
    pending.current?.();
    pending.current = after ?? null;
    setToast({ text, undo: () => { clearTimeout(timer.current); pending.current = null; setToast(null); undo(); } });
    timer.current = setTimeout(() => {
      setToast(null);
      const run = pending.current;
      pending.current = null;
      run?.();
    }, ms);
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
                offer('Review deleted', () => setDeleting(false), 4500, () =>
                  void deleteReview(userId, mediaId).then(onChanged).catch(() => setDeleting(false)));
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
      {toast && createPortal(<Toast text={toast.text} onUndo={toast.undo} onClose={() => setToast(null)} />, document.body)}
    </>
  );

  return { visible, hidden, menu, overlays };
}

function AllReviews({
  reviews,
  type,
  userId,
  revealed,
  reveal,
  state,
  more,
  onMore,
  mediaId,
  onEdit,
  onChanged
}: {
  reviews: Review[];
  type: MediaType;
  userId: string;
  revealed: number[];
  reveal: (id: number) => void;
  state: RvState;
  /** The game has reviews older than the ones fetched. */
  more: boolean;
  onMore: () => void;
  mediaId: number;
  onEdit: () => void;
  /** Something about the list changed on the server: fetch it again. */
  onChanged: () => void;
}) {
  const { rating, who, sort, hide, limit, setLimit, openId, setOpenId, narrowed } = state;
  const safety = useReviewSafety(reviews, userId, mediaId, onChanged);
  // what this list shows: blocked people are already gone (the database hides them),
  // muted ones are dropped here, and so is a review of yours mid-delete
  reviews = safety.visible;
  const sentinel = useRef<HTMLDivElement>(null);

  const byRating = (l: Review[]) => (rating === 'any' ? l : l.filter(r => r.rating === Number(rating)));
  const byWho = (l: Review[]) => (who === 'all' ? l : l.filter(r => r.progress === who));
  // your own review is yours to read: a spoiler filter never hides it
  const bySpoiler = (l: Review[]) => (hide ? l.filter(r => !r.spoiler || r.user_id === userId) : l);

  const filtered = useMemo(() => {
    // copied first: with no filter on, the filters hand back `reviews` itself
    const list = [...bySpoiler(byWho(byRating(reviews)))].sort(mineFirst(userId));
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
              menu={safety.menu(r, onEdit)}
            />
          ))}
        </div>
      )}
      {safety.hidden > 0 && (
        <p className="m-0 text-[13px] text-white/45">
          {safety.hidden} {safety.hidden === 1 ? 'review' : 'reviews'} hidden from people you muted or blocked
        </p>
      )}
      {safety.overlays}

      {limit < filtered.length ? (
        <div ref={sentinel} className="py-2 text-center text-meta text-white/50">
          Loading more reviews…
        </div>
      ) : more ? (
        <button
          type="button"
          onClick={onMore}
          className="mx-auto mt-1 h-10 cursor-pointer rounded-control border border-white/16 px-[18px] text-body font-bold text-white/85 transition-colors hover:border-white/28 hover:bg-white/6"
        >
          Load older reviews
        </button>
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

/** Billed cast. Photos are TMDB paths, so the size is chosen here rather than being
 *  frozen into the row when the film was added. */
/** The whole series as one strip of covers, in reading order, with the book you are
 *  on marked. Stored in Postgres when the first book of the series was catalogued, so
 *  drawing this costs Hardcover nothing; only opening a book nobody has added yet does. */
function Series({
  list,
  name,
  here
}: {
  list: GameDetail['series'];
  name: string | null;
  here: string | null;
}) {
  const navigate = useNavigate();
  const [opening, setOpening] = useState('');
  const [err, setErr] = useState('');

  async function open(b: GameDetail['series'][number]) {
    if (opening) return;
    setErr('');
    setOpening(b.externalId);
    try {
      navigate(`/books/${await openSeriesBook(b.externalId)}`);
    } catch (e) {
      setErr(errText(e, `Could not open ${b.title}.`));
    } finally {
      setOpening('');
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <h2 className={HEAD}>{name ?? 'The series'}</h2>
        <span className="text-body text-ink-muted">{list.length}</span>
        {err && <span className="text-meta text-coral-soft">{err}</span>}
      </div>

      {/* One row that scrolls rather than a grid that wraps: a series runs to forty
          books, and wrapping buries the one you are actually on. */}
      <div className="flex gap-4 overflow-x-auto pb-1">
        {list.map(b => {
          const on = !!here && b.externalId === here;
          const busy = opening === b.externalId;
          return (
            <button
              key={b.externalId}
              type="button"
              // the book you are reading about is the one place this cannot go
              disabled={on || !!opening}
              onClick={() => open(b)}
              title={on ? b.title : `Open ${b.title}`}
              aria-current={on ? 'page' : undefined}
              className={`relative w-28 shrink-0 rounded-control transition-opacity ${
                on ? 'cursor-default' : 'cursor-pointer hover:opacity-80 disabled:cursor-wait'
              }`}
            >
              {b.cover ? (
                <img
                  src={b.cover}
                  alt={b.title}
                  loading="lazy"
                  className={`aspect-2/3 w-full rounded-control border object-cover ${
                    on ? 'border-coral' : 'border-white/8'
                  }`}
                />
              ) : (
                <span
                  className={`flex aspect-2/3 w-full items-center justify-center rounded-control border p-2 text-center text-micro font-bold text-white/40 ${
                    on ? 'border-coral' : 'border-white/8'
                  }`}
                  style={{ background: '#161214' }}
                >
                  {b.title}
                </span>
              )}

              {busy && (
                <span className="absolute inset-0 flex items-center justify-center rounded-control bg-ground/70">
                  <Spinner label={`Opening ${b.title}`} />
                </span>
              )}

              {b.position !== null && (
                <span
                  className="absolute bottom-1 right-1 rounded-control px-1.5 py-0.5 text-micro font-extrabold text-ink-inverse"
                  style={{ background: 'var(--color-gold)' }}
                >
                  #{b.position}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Cast({ list }: { list: GameDetail['cast'] }) {
  const [all, setAll] = useState(false);

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <h2 className={HEAD}>Cast</h2>
        <span className="text-body text-ink-muted">{list.length}</span>
        {list.length > CAST_PREVIEW && (
          <button
            type="button"
            onClick={() => setAll(a => !a)}
            className="ml-auto h-9 cursor-pointer rounded-control border border-white/16 bg-panel/70 px-4 text-meta font-bold transition-colors hover:border-coral hover:bg-coral/12 hover:text-coral"
          >
            {all ? 'Show less' : 'Full cast'}
          </button>
        )}
      </div>

      {/* Collapsed shows one full row at whatever width happens to be: how many faces
          fit is a layout answer, so rows past the first are given no height and clipped
          rather than a fixed count being sliced off and left to wrap. */}
      <div
        className={`grid [grid-template-columns:repeat(auto-fill,minmax(132px,1fr))] ${
          all ? 'gap-4' : 'gap-x-4 overflow-hidden [grid-auto-rows:0] [grid-template-rows:auto]'
        }`}
      >
        {list.map(c => (
          <div key={`${c.name}-${c.character ?? ''}`} className="flex flex-col gap-2.5">
            {castPhoto(c.photo) ? (
              <img
                src={castPhoto(c.photo)!}
                alt=""
                loading="lazy"
                className="aspect-3/4 w-full rounded-control border border-white/8 object-cover"
              />
            ) : (
              <span
                aria-hidden
                className="flex aspect-3/4 w-full items-center justify-center rounded-control border border-white/8 text-[26px] font-extrabold text-white/28"
                style={{
                  background:
                    'repeating-linear-gradient(135deg, rgba(255,255,255,.035) 0 10px, transparent 10px 20px), #161214'
                }}
              >
                {initials(c.name)}
              </span>
            )}
            <span className="truncate text-meta font-bold" title={c.name}>{c.name}</span>
            {c.character && (
              <span className="-mt-1.5 truncate text-micro text-ink-muted" title={c.character}>
                {c.character}
              </span>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

/** First letters of the first two words — "Tom Holland" reads better than "T". */
const initials = (name: string) =>
  name.split(/\s+/).slice(0, 2).map(w => w[0] ?? '').join('').toUpperCase();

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

  const bar = (dir: -1 | 1) => (
    <button
      type="button"
      aria-label={dir < 0 ? 'Scroll up' : 'Scroll down'}
      onClick={() => setOffset(o => Math.min(maxOffset, Math.max(0, o + dir * 2)))}
      className="flex h-[34px] w-full cursor-pointer items-center justify-center rounded-control border border-white/16 bg-panel/70 text-white/70 hover:border-coral hover:bg-coral/12 hover:text-coral"
    >
      <ChevronDown size={18} className={dir < 0 ? 'rotate-180' : ''} />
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
            <Play size={26} className="text-ink-inverse" />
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
          {paged && (offset > 0 ? bar(-1) : <div className="h-[34px] shrink-0" />)}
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
                    <span className="absolute left-1/2 top-1/2 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-scrim/60">
                      <Play size={12} className="text-ink" />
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
          {paged && (offset < maxOffset ? bar(1) : <div className="h-[34px] shrink-0" />)}
        </div>
      </div>

      {playing !== null && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center bg-scrim/88 p-6"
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
                : `No other covers are saved for ${title} yet.`}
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
                <span className="absolute left-1.5 top-1.5 rounded-control bg-scrim/75 px-1.5 py-0.5 text-micro font-bold">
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

function ConfirmRemove({
  title,
  hasReview,
  onCancel,
  onConfirm
}: {
  title: string;
  hasReview: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const panel = useDialog(true, onCancel);

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-scrim/78 p-6 backdrop-blur-[6px]"
      onClick={onCancel}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="remove-title"
        aria-describedby="remove-body"
        onClick={e => e.stopPropagation()}
        className="w-full max-w-[460px] rounded-panel border border-white/10 bg-raised p-6 shadow-lifted"
      >
        <h3 id="remove-title" className="text-title font-bold">
          Remove {title}?
        </h3>
        <p id="remove-body" className="mt-2 text-body text-ink-muted">
          It comes off your shelf along with the status and rating you gave it.
          {hasReview && ' Your review of it is deleted too.'} This cannot be undone.
        </p>
        <div className="mt-5 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="h-10 cursor-pointer rounded-control border border-white/16 px-[18px] text-body font-bold text-white/85 transition-colors hover:border-white/28 hover:bg-white/6"
          >
            Keep it
          </button>
          <button type="button" onClick={onConfirm} className={CORAL}>
            {hasReview ? 'Remove and delete review' : 'Remove from library'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Whatever is not a status or a rating; today only removing. Right-aligned because
 *  it sits at the end of the action bar, where a left-aligned menu would run off. */
function MoreMenu({ onRemove }: { onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const { trigger, menu, onKeyDown } = useMenu(open, () => setOpen(false));

  return (
    <div className="relative shrink-0">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="More actions"
        title="More actions"
        onClick={() => setOpen(o => !o)}
        className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-control border border-white/16 text-white/80 transition-colors hover:border-white/32 hover:text-white"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>

      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label="More actions"
          onKeyDown={onKeyDown}
          className={`${MENU} right-0 top-11 w-64`}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onRemove();
            }}
            className="cursor-pointer rounded-control px-2.5 py-2 text-left text-meta font-semibold text-coral-soft hover:bg-coral/14"
          >
            Remove from library
            <span className="block text-micro font-normal text-coral-soft/75">
              Takes it off your shelf for good
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

function StatusMenu({
  value,
  type,
  onPick,
  disabled,
  options = STATUS_ORDER,
  compact,
  askFinish,
  finished,
  releasedOn
}: {
  value: Status | null;
  type: MediaType;
  onPick: (s: Status, finish?: Finish) => void;
  disabled?: boolean;
  options?: Status[];
  compact?: boolean;
  askFinish?: boolean;
  finished?: Finish | null;
  releasedOn?: string | null;
}) {
  const [open, setOpen] = useState(false);

  // adding is the details page's own button; until then there is no shelf row to set
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const { trigger, menu, onKeyDown } = useMenu(open && !disabled, () => setOpen(false));
  const current = value ? STATUS_META[value] : null;
  const stamp =
    value === STATUS.finished ? finishedLabel(finished?.at ?? null, finished?.precision ?? null) : '';

  return (
    <div className="relative shrink-0">
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        title={disabled ? `Add this ${type} first` : undefined}
        onClick={() => setOpen(o => !o)}
        className={`flex items-center gap-2.5 rounded-control border border-white/16 bg-white/6 font-bold ${
          compact ? 'h-8 min-w-34 pl-2.5 pr-2 text-micro' : 'h-[38px] min-w-42 pl-3.5 pr-3 text-meta'
        } transition-colors not-disabled:cursor-pointer not-disabled:hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40`}
      >
        <span
          className="h-2 w-2 shrink-0 rounded-control"
          style={{ background: current?.dot ?? 'rgba(255,255,255,.3)' }}
        />
        <span className="mr-auto whitespace-nowrap">
          {value ? statusLabel(value, type) : 'Add to shelf'}
          {/* the date rides on the label rather than sitting beside it: one control,
              one thing it says, and nothing to realign when there is no date */}
          {stamp && ` · ${stamp}`}
        </span>
        <ChevronDown className={`shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && !disabled && (
        <div
          ref={menu}
          role="menu"
          aria-label="Set status"
          onKeyDown={onKeyDown}
          className={`${MENU} left-0 top-11 w-fit min-w-64`}
        >
          <StatusOptions
            value={value}
            type={type}
            options={options}
            askFinish={askFinish}
            finished={finished}
            releasedOn={releasedOn}
            onPick={(s, finish) => {
              onPick(s, finish);
              setOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

/** The title of the page a profile was opened from, for its back rail. */
const HereTitle = createContext('');
const PAGE_CELL = 'flex flex-col gap-12';

/** The page's own layout in grey blocks: hero, actions, stars, blurb, then All reviews. */
function MediaSkeleton() {
  let n = 0;
  const d = () => n++ * 0.04;
  return (
    <div className="flex flex-col gap-12">
      <div className="flex gap-10">
        <Skeleton w={220} variant="cover" r={10} delay={d()} />
        <div className="flex flex-1 flex-col gap-4 pt-2">
          <Skeleton variant="text" w={120} delay={d()} />
          <Skeleton h={40} w="62%" delay={d()} />
          <Skeleton variant="text" w="44%" delay={d()} />
          <div className="mt-2 flex gap-2.5">
            <Skeleton w={150} h={42} r={10} delay={d()} />
            <Skeleton w={120} h={42} r={10} delay={d()} />
            <Skeleton w={42} h={42} r={10} delay={d()} />
          </div>
          <Skeleton w={150} h={26} delay={d()} />
          <Skeleton variant="text" w="96%" delay={d()} />
          <Skeleton variant="text" w="92%" delay={d()} />
          <Skeleton variant="text" w="70%" delay={d()} />
        </div>
      </div>
      <div className="flex flex-col gap-5 border-t border-white/10 pt-9">
        <div className="flex justify-between"><Skeleton h={24} w={160} delay={d()} /><Skeleton variant="text" w={70} delay={d()} /></div>
        <div className="flex gap-2.5">{[0, 1, 2, 3].map(i => <Skeleton key={i} w={170} h={40} r={10} delay={d()} />)}</div>
        {[0, 1, 2].map(i => (
          <div key={i} className="flex gap-3.5 rounded-panel border border-white/8 p-6">
            <Skeleton w={44} h={44} delay={d()} />
            <div className="flex flex-1 flex-col gap-2.5 pt-1"><Skeleton variant="text" w="30%" delay={d()} /><Skeleton variant="text" w="80%" delay={d()} /></div>
            <Skeleton w={96} h={18} delay={d()} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Shell({
  cover,
  onBack,
  type,
  to,
  children
}: {
  cover?: string | null;
  onBack: () => void;
  /** Picks the rail's accent dot. */
  type: MediaType;
  /** Where the rail actually goes, so it cannot promise a page it will not open. */
  to: string;
  children: React.ReactNode;
}) {
  return (
    <div className="relative min-h-full bg-ground text-white">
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
                'linear-gradient(180deg, rgba(13,11,12,.2) 0%, rgba(13,11,12,.75) 60%, var(--color-ground) 100%)'
            }}
          />
        </div>
      )}

      {/* The rail is pinned to the scroll viewport, which starts under the title
          bar and the top bar. A zero-height sticky wrapper keeps it out of the layout flow, so the
          content column stays centred on the full width the way the mock has it. */}
      <div className="sticky top-0 z-20 h-0">
        <button
          type="button"
          onClick={onBack}
          aria-label={`Back to ${to}`}
          className="group flex h-[calc(100vh-28px-var(--bar-h))] w-16 cursor-pointer flex-col items-center justify-between border-r border-white/8 bg-raised/72 py-7 text-white/78 backdrop-blur-[14px] transition-[width,background-color,color] motion-reduce:transition-[background-color,color] duration-250 ease-[cubic-bezier(.65,0,.35,1)] hover:w-21 hover:bg-coral/12 hover:text-coral"
        >
          <svg aria-hidden="true"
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
          <span className="whitespace-nowrap text-[12px] font-extrabold uppercase tracking-[.1em] [writing-mode:vertical-rl] [transform:rotate(180deg)]">
            Back to {to}
          </span>
          <span
            className="h-1.5 w-1.5 bg-[var(--dot)] transition-colors group-hover:bg-coral"
            style={{ '--dot': `var(--color-${type}s)` } as React.CSSProperties}
          />
        </button>
      </div>

      <div className="relative mx-auto flex max-w-[1240px] flex-col gap-12 pb-24 pl-28 pr-12 pt-14">
        {children}
      </div>
    </div>
  );
}
