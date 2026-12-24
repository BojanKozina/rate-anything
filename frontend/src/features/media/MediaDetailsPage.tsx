import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { Cover, Spinner, TOAST, UNDO } from '@/components/controls';
import { CoverTint } from '@/components/coverTint';
import { NotFound, ServerError } from '@/components/errors/pages';
import { ChevronDown, Heart } from '@/components/icons';
import { useDialog, useMenu } from '@/components/overlay';
import { PageLoader, Skeleton } from '@/components/Skeleton';
import { StarPicker } from '@/components/stars';
import { CATS } from '@/features/home/homeData';
import { fetchPicks } from '@/features/home/widgets/data';
import type { Pick } from '@/features/home/widgets/data';
import {
  CREDIT_ROLES,
  REVIEW_PAGE,
  STATUS,
  STATUS_META,
  STATUS_ORDER,
  cacheCover,
  castPhoto,
  enrichThinCatalogDetail,
  errText,
  fetchGameDetail,
  finishedLabel,
  saveCatalogItem,
  releaseState,
  removeFromLibrary,
  saveReview,
  setShelfState,
  shelfWrite,
  statusLabel
} from '@/features/library/api';
import type { Asset, Finish, GameDetail, MediaType, ShelfPatch, Status } from '@/features/library/api';
import { FinishPopup } from '@/features/library/FinishDialog';
import { MENU_ROW, StatusOptions } from '@/features/library/StatusOptions';
import { answerLeft, choices, openLeave, useLeft } from '@/features/left/data';
import type { Left } from '@/features/left/data';
import { Paper, useSay } from '@/features/left/parts';
import { BODY_MAX, TITLE_MAX, over, overflowNote } from '@/features/library/review';
import { saveShelf } from '@/features/profile/api';
import { supabase } from '@/lib/supabaseClient';
import { ON_REVIEW, Reviews } from './Reviews';
import { QUIET_LINK, WantButton, useNext } from '@/features/library/NextPart';
import { findSeries, useLooseEnds } from '@/features/library/useLooseEnds';
import { Stage } from './Stage';
import { CORAL, DROP, EDGE, Expandable, HEAD } from './parts';
import { MENU_SAVED, opensWith, titled } from '@/features/library/menuTag';
import type { MenuSaved } from '@/features/library/menuTag';

const SOURCE_LABEL: Record<MediaType, string> = { game: 'IGDB', movie: 'TMDB', book: 'Hardcover' };
const KIND: Record<MediaType, string> = { game: 'Game', movie: 'Movie', book: 'Book' };
/** Each source's score on its own scale; all three are stored out of 100. */
const sourceScore = (type: MediaType, n: number) =>
  type === 'game' ? String(Math.round(n)) : (n / (type === 'movie' ? 10 : 20)).toFixed(1);
/** Fewer than this and the source's score says more about who voted than about the title. */
const MIN_RATINGS = 10;
/** Above this many names, "Full cast" is offered. */
const CAST_PREVIEW = 8;
/** Long titles step down so four lines always fit beside the cover. */
const titleSize = (n: number) => (n > 90 ? 32 : n > 44 ? 42 : n > 22 ? 62 : n > 14 ? 78 : 96);
const FIELD =
  'w-full border-0 border-b border-ink/20 bg-transparent py-2 text-ink outline-none! placeholder:text-ink/50 focus:border-coral aria-invalid:border-coral-soft';
/** The first sentence, for the line under the title. */
const firstLine = (text: string | null) =>
  (text ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z"“])/)[0];
const MISSING = 'missing';

/** One page for every medium: the catalog row, the shelf row and the review list are
 *  the same shape whatever it is. `type` only picks the wording and the credit roles. */
export default function MediaDetailsPage({ type }: { type: MediaType }) {
  // Keyed on the id: the series strip moves between books on the same route, and a
  // page carried over would show the last book while writing to the next one.
  const { id } = useParams();
  return <Details key={id} type={type} />;
}

function Details({ type }: { type: MediaType }) {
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
    loose?: boolean;
    left?: boolean;
    /** Opened from another title's page: that title's name. */
    title?: string;
    /** "Write a review" was asked for from outside the page; a new number each time. */
    write?: number;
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
  const backTo = opener?.title
    ? opener.title
    : fromProfile
    ? 'profile'
    : opener?.loose
    ? 'loose ends'
    : opener?.left
    ? 'left for you'
    : fromDiscover
      ? (opener?.discoverPath === '/discover/tv' ? 'taste tv' : 'discover')
      : page === 0
        ? 'home'
        : CATS[page - 1];
  const back = () =>
    // one title at a time: each page in the history still knows where it was opened from
    opener?.title || fromProfile || opener?.loose || opener?.left
      ? navigate(-1)
      : fromDiscover
        ? navigate(opener?.discoverPath || '/discover', { state: opener?.discoverState })
        : navigate('/home', { state: { page } });

  const [userId, setUserId] = useState('');
  const [game, setGame] = useState<GameDetail | null>(null);
  /** The source is being asked for what this title is missing. */
  const [filling, setFilling] = useState(false);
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
  const [pop, setPop] = useState(false);
  const favTimer = useRef<number | null>(null);
  /** Set when hearting an unshelved game had to create the shelf row, so Undo can
   *  take it back out instead of leaving a Not started game nobody added. */
  const addedByHeart = useRef(false);
  const [draftErr, setDraftErr] = useState('');
  const [picking, setPicking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  /** The finish question is open, and what to do once it is answered: rating or
   *  reviewing something you have not started means you finished it. */
  const [asking, setAsking] = useState<{ rating?: number; write?: boolean } | null>(null);
  const [peek, setPeek] = useState(0);
  const composer = useRef<HTMLFormElement>(null);

  /** How many reviews the last fetch asked for. A ref, so the reloads after posting
   *  or removing keep whatever the reader has already pulled in. */
  const reviewCap = useRef(REVIEW_PAGE);
  const loadReq = useRef(0);

  /** The same title with more of its catalogue data. Your own row stays as it is on screen:
   *  this one may have been read before the stars you just gave were saved. */
  const refill = (full: GameDetail) => setGame(g => (g?.id === full.id ? { ...full, mine: g.mine } : full));

  /** Fills what the catalog is missing from the source, then swaps the fuller title in. */
  const enrich = useCallback(
    (detail: GameDetail, uid: string, wantCovers = false) => {
      const reqId = loadReq.current;
      setFilling(true);
      void enrichThinCatalogDetail(type, detail, wantCovers)
        .then(updated => (updated ? fetchGameDetail(mediaId, uid, reviewCap.current) : null))
        .then(full => {
          if (full && reqId === loadReq.current) refill(full);
        })
        .catch(() => {})
        .finally(() => reqId === loadReq.current && setFilling(false));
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
        // a book's series comes with the book; a game's or movie's is asked for once
        if (type !== 'book' && !detail.seriesChecked)
          void findSeries(type, [mediaId])
            .then(found => (found ? fetchGameDetail(mediaId, uid, reviewCap.current) : null))
            .then(full => {
              if (full && reqId === loadReq.current) refill(full);
            })
            .catch(() => {});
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
    if (!composing) return;
    composer.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    composer.current?.querySelector('input')?.focus({ preventScroll: true });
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
    forget('repost');
    setDraft({
      title: ownReview.title ?? '', body: ownReview.body ?? '', spoiler: true,
      status: ownReview.progress ?? game?.mine?.status ?? null, rating: ownReview.rating
    });
    setComposing(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownReview]);

  // "Write a review" from the right-click menu: the same as the button here, once there is something to review
  const writeNow = useRef<(() => void) | null>(null);
  const asked = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!opener?.write || asked.current === opener.write || !game) return;
    asked.current = opener.write;
    forget('write');
    writeNow.current?.();
  }, [opener?.write, game]);

  // the menu can change the very title this page shows, which keeps its own copy
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<MenuSaved>).detail.id === mediaId && userId) void load(userId);
    };
    window.addEventListener(MENU_SAVED, on);
    return () => window.removeEventListener(MENU_SAVED, on);
  }, [mediaId, userId, load]);

  if (err === MISSING) return <NotFound />;
  if (err && !game) return <ServerError onRetry={async () => !!userId && !!(await load(userId))} />;
  // Same shell while it loads, so the way back is there throughout.
  if (!game)
    return (
      <Shell type={type} to={backTo} onBack={back}>
        <PageLoader loading skeleton={<MediaSkeleton />} onTimeout={() => setErr('Timed out')} />
      </Shell>
    );

  const myReview = game.reviews.find(r => r.user_id === userId) ?? null;
  const rating = game.mine?.rating ?? 0;
  const status = game.mine?.status ?? null;
  const cover = (game.mine?.coverAssetId
    ? game.covers.find(c => c.id === game.mine!.coverAssetId)?.path
    : null) ?? game.covers[0]?.path ?? null;
  const out = releaseState(game.releaseDate);
  // the design shows these two roles only, in this order
  const credits = CREDIT_ROLES[type]
    .map((role, i) => ({ role, names: [...new Set(game.credits.filter(c => c.role === role).map(c => c.name))].slice(0, i ? 2 : 3) }))
    .filter(c => c.names.length);
  const year = game.releaseDate?.slice(0, 4);
  const meta = [KIND[type], year, credits.find(c => c.role === CREDIT_ROLES[type][0])?.names[0]].filter(Boolean).join(', ');
  const line = firstLine(game.description || game.summary);
  const themes = game.themes.filter(t => t.accuracy > 0.1).slice(0, 6);
  const about = [game.description, game.summary].filter((t, i, a): t is string => !!t && a.indexOf(t) === i);
  const scored = game.externalRating !== null && (game.externalRatingCount ?? 0) >= MIN_RATINGS;

  // search results open here before being added, so there may be no shelf row at all
  const shelved = !!game.mine;
  /** Nothing to shelve until it exists. A row that is already on a shelf keeps every
   *  control it had: dates move, and stranding somebody's row because a provider
   *  pushed a release back would be worse than the thing this prevents. */
  const shelvable = out.released || shelved;
  const untouched = !status || status === STATUS.notStarted;
  const tooLong = !!over(draft.title, TITLE_MAX) || !!over(draft.body, BODY_MAX);

  const mark = titled({ mediaId, type, title: game.name, cover, year });
  const openCompose = (as: Status | null = status, score = rating) => {
    setDraft({
      title: myReview?.title ?? '',
      body: myReview?.body ?? '',
      spoiler: myReview?.spoiler ?? false,
      // an edit reopens what was posted; a new review starts from the shelf
      status: myReview?.progress ?? as,
      rating: myReview?.rating ?? score
    });
    setComposing(true);
  };
  const write = !shelvable ? null : () => (untouched && !myReview ? setAsking({ write: true }) : openCompose());
  writeNow.current = () => (composing ? composer.current?.querySelector('input')?.focus() : write?.());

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
    setGame(g => g && {
      ...g,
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
      setGame(g => g && { ...g, mine: before });
      setSaveErr(errText(e, 'Could not save that.'));
      return false;
    }
  };

  const pickRating = (n: number) =>
    untouched ? setAsking({ rating: n }) : void patchMine({ rating: n === rating ? null : n });

  async function finish(finished: Finish) {
    const then = asking;
    setAsking(null);
    const ok = await patchMine({ status: STATUS.finished, finished, ...(then?.rating ? { rating: then.rating } : {}) });
    if (ok && then?.write) openCompose(STATUS.finished);
  }

  async function toggleFav(next: boolean) {
    setPop(next);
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

  async function saveCover(assetId: number | null) {
    const before = game!.mine;
    setPicking(false);
    setSaveErr('');
    setGame(g => g && {
      ...g,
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
      setGame(g => g && { ...g, mine: before });
      setSaveErr(errText(e, 'Could not change the cover.'));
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
    if (!draft.rating) return setDraftErr('Pick a star rating first.');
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

  const form = composing && (
    <form
      ref={composer}
      onSubmit={e => {
        e.preventDefault();
        postReview();
      }}
      className="mb-7 flex flex-col gap-3.5 rounded-panel bg-sunk px-6 py-5.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <b className="text-[20px]">Your review</b>
        <span className="flex items-center gap-3">
          <StatusMenu
            small
            type={type}
            options={ON_REVIEW}
            value={draft.status}
            onPick={s => setDraft({ ...draft, status: s })}
          />
          <span className="-my-1.5 flex items-center py-1.5">
            <StarPicker
              value={draft.rating}
              onPick={(n: number) => setDraft({ ...draft, rating: n })}
              size={24}
              gap={6}
              box="h-9"
            />
          </span>
        </span>
        <span className="w-full text-[13px] text-ink/62">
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
        className={`${FIELD} text-[18px] font-bold`}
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
        className={`${FIELD} resize-y text-[16px] leading-[1.55]`}
      />
      <Limit id="rv-body" value={draft.body} max={BODY_MAX} what="review" />
      <label className="flex w-fit cursor-pointer select-none items-center gap-2.5 text-[14px] font-bold">
        <input
          type="checkbox"
          checked={draft.spoiler}
          onChange={e => setDraft({ ...draft, spoiler: e.target.checked })}
          className="ckb"
        />
        Contains spoilers
      </label>
      {draftErr && <span role="alert" className="text-[14px] text-coral-soft">{draftErr}</span>}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            setComposing(false);
            setDraftErr('');
          }}
          className={EDGE}
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={tooLong}
          title={tooLong ? 'Trim it under the limit first' : undefined}
          className={CORAL}
        >
          Post review
        </button>
      </div>
    </form>
  );

  return (
    <Shell cover={cover} type={type} to={backTo} onBack={back}>
      <PageLoader loading={false} skeleton={<MediaSkeleton />}>
        <div {...opensWith({ title: game.name })} className="flex flex-col gap-[var(--gap)]">
          {/* above the sections after it: the status menu is tall enough to reach them */}
          <div className="md-cols relative z-20">
            <div>
              <span {...mark} className="block">
                <Cover
                  key={cover}
                  src={cover}
                  alt={game.name}
                  className={`${type === 'book' ? 'aspect-2/3' : 'aspect-3/4'} w-full rounded-control ring-1 ring-ink/13 motion-safe:animate-[skIn_.35s_ease-out]`}
                />
              </span>
              {shelved && game.covers.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPicking(true);
                    if (userId) enrich(game, userId, true);
                  }}
                  className={`${EDGE} mt-3.5 w-full`}
                >
                  Change cover {game.covers.length > 1 && <span className="text-ink/62">{game.covers.length}</span>}
                </button>
              )}
            </div>

            <div className="flex min-w-0 flex-col">
              <div className="flex h-[calc(var(--band)-var(--top))] flex-col justify-end gap-3.5 pb-8.5 max-[1180px]:pb-6.5">
                <span className="flex items-center gap-2.5 text-[16px] font-bold text-ink/85">
                  {meta}
                  {!out.released && (
                    <span className="rounded-md bg-ink px-2 py-0.5 text-[13px] text-ink-inverse">{out.label}</span>
                  )}
                </span>
                <h1
                  {...mark}
                  title={game.name}
                  className="title-in line-clamp-4 shrink-0 pb-[.08em] font-bold leading-[1.04] tracking-[-0.035em] [overflow-wrap:anywhere]"
                  style={{ fontSize: `min(${titleSize(game.name.length)}px, var(${game.name.length > 64 ? '--h1-long' : '--h1'}))` }}
                >
                  {game.name}
                </h1>
                {line ? (
                  <p className={`${game.seriesName ? 'line-clamp-1' : 'line-clamp-2'} max-w-200 shrink-0 text-[20px] leading-[1.4] text-ink/90`}>{line}</p>
                ) : filling && <Skeleton w="min(420px,70%)" h={18} />}
                {game.seriesName && (
                  <span className="text-[16px] font-bold">
                    {game.seriesPosition
                      ? `#${game.seriesPosition}${game.seriesCount ? ` of ${game.seriesCount}` : ''} in `
                      : 'Part of '}
                    {game.seriesName}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3.5 pb-[18px] pt-6.5">
                <StatusMenu
                  value={status}
                  type={type}
                  disabled={!shelvable}
                  onPick={s => (s === STATUS.finished ? setAsking({}) : void patchMine({ status: s }))}
                  onRemove={shelved ? () => setConfirming(true) : undefined}
                />
                <span className="flex items-center gap-2.5" title={shelvable ? undefined : `It is not out yet, so there is no ${type} to rate`}>
                  <StarPicker
                    label="Your rating"
                    value={rating}
                    onPick={pickRating}
                    onHover={setPeek}
                    size={36}
                    gap={10}
                    box="h-12"
                    disabled={!shelvable}
                  />
                  <b className="min-w-7.5 text-[20px] tabular-nums text-gold">{(shelvable && peek) || rating || ''}</b>
                </span>
                <button
                  type="button"
                  aria-pressed={!!game.mine?.favourited}
                  aria-label={game.mine?.favourited ? 'Remove from favourites' : 'Add to favourites'}
                  onClick={() => void toggleFav(!game.mine?.favourited)}
                  disabled={!shelvable}
                  className={`${EDGE} hover:[&_svg]:text-coral ${game.mine?.favourited ? '!border-coral bg-[#4a2224] text-[#ffb3b3]' : ''}`}
                >
                  <span className="relative">
                    <Heart
                      size={18}
                      on={game.mine?.favourited}
                      className={`${game.mine?.favourited ? 'text-coral' : ''} ${pop ? 'motion-safe:animate-[favPop_.45s_ease-out]' : ''}`}
                    />
                    {pop && (
                      <span aria-hidden className="motion-reduce:hidden">
                        {Array.from({ length: 8 }, (_, i) => (
                          <i key={i} className="fav-ray" style={{ '--a': `${i * 45}deg` } as React.CSSProperties} />
                        ))}
                      </span>
                    )}
                  </span>
                  {game.mine?.favourited ? 'Favourite' : 'Add to favourites'}
                </button>

                <span className="flex items-center gap-2.5 min-[1181px]:ml-auto">
                  <button
                    type="button"
                    onClick={() => navigate(`/discover?view=tv&seed=${mediaId}`, { state: { tuneSeedTitle: game.name } })}
                    className={EDGE}
                  >
                    Tune Taste TV
                  </button>
                  {shelved && <MoreMenu userId={userId} mediaId={mediaId} onLeave={() => openLeave({ media: { id: mediaId, title: game.name, type, cover } })} onRemove={() => setConfirming(true)} />}
                  <button type="button" onClick={() => write?.()} disabled={!write} className={CORAL}>
                    {!shelvable ? out.label : myReview ? 'Edit review' : 'Write a review'}
                  </button>
                </span>
              </div>

              {(scored || status === STATUS.finished) && (
                <div className="mb-6.5 flex min-h-10 flex-wrap items-center gap-x-6.5 gap-y-1 text-[15px]">
                  {scored && (
                    <span>
                      <b className="text-[20px]">{SOURCE_LABEL[type]} {sourceScore(type, game.externalRating!)}</b>
                      <span className="text-ink/62">, {game.externalRatingCount!.toLocaleString('en-US')} ratings</span>
                    </span>
                  )}
                  {status === STATUS.finished && (
                    <span className="text-ink/62">
                      {statusLabel(status, type)}{' '}
                      <button
                        type="button"
                        onClick={() => setAsking({})}
                        className="cursor-pointer text-[14px] font-bold text-ink underline decoration-ink/35 underline-offset-4 hover:decoration-ink"
                      >
                        {finishedLabel(game.mine!.finishedAt, game.mine!.finishedPrecision) || 'No date. Add one'}
                      </button>
                    </span>
                  )}
                </div>
              )}
              {saveErr && <p role="alert" className="mb-4 text-[14px] text-coral-soft">{saveErr}</p>}

              {themes.length ? (
                <div className="grid grid-cols-2 gap-x-12 gap-y-[18px] max-[1180px]:grid-cols-1 max-[1180px]:gap-y-3">
                  {themes.map(t => (
                    <div key={t.name} className="grid grid-cols-[minmax(0,216px)_minmax(80px,1fr)] items-center gap-3.5 text-[14px] font-bold leading-tight">
                      {t.name}
                      <span className="h-2 overflow-hidden rounded bg-ink/9">
                        <span className="block h-full" style={{ width: `${Math.round(t.accuracy * 100)}%`, background: `var(--color-${type}s)` }} />
                      </span>
                    </div>
                  ))}
                </div>
              ) : filling ? <div className="md-lines h-21" /> : <span className="text-ink/62">No themes yet</span>}
            </div>
          </div>

          <LeftHere mediaId={mediaId} onSaved={() => void load(userId)} />

          {game.series.length > 1 && <Series mediaId={mediaId} from={game.name} type={type} list={game.series} name={game.seriesName} here={game.externalId} at={game.seriesPosition} />}

          <Stage type={type} trailers={game.trailers} shots={game.screenshots} />

          {game.cast.length > 0 && <Cast list={game.cast} />}

          <div className="md-cols">
            <div className="flex min-w-0 flex-col gap-9">
              <section>
                <h2 className={`${HEAD} mb-3.5`}>About</h2>
                {about.length ? (
                  <Expandable lines={12} className="text-pretty text-[16px] leading-[1.6] text-ink/82 [overflow-wrap:anywhere]">
                    {about.map(t => <p key={t} className="mb-3 last:mb-0">{t.replace(/<[^>]+>/g, ' ')}</p>)}
                  </Expandable>
                ) : filling ? <div className="md-lines h-45" /> : <p className="text-[16px] text-ink/82">That’s all we could find on this one.</p>}
              </section>
              {(credits.length > 0 || year) && (
                <section>
                  <h2 className={`${HEAD} mb-3.5`}>Credits</h2>
                  <dl className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-3 gap-y-3 text-[15px]">
                    {credits.map(c => <Fact key={c.role} label={c.role}>{c.names.join(', ')}</Fact>)}
                    {year && (
                      <Fact label={type === 'book' ? 'published' : 'released'}>
                        {/* the import stores 1 January when only the year is known */}
                        {game.releaseDate!.endsWith('-01-01') ? year : new Date(`${game.releaseDate!.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, {
                          year: 'numeric', month: 'long', day: 'numeric'
                        })}
                      </Fact>
                    )}
                  </dl>
                </section>
              )}
            </div>
            <Reviews
              reviews={game.reviews}
              type={type}
              title={game.name}
              userId={userId}
              mediaId={mediaId}
              more={game.moreReviews}
              composer={form}
              onMore={() => void loadOlderReviews()}
              onWrite={write}
              onChanged={() => void load(userId)}
            />
          </div>

          <Similar mediaId={mediaId} from={game.name} />
        </div>
      </PageLoader>

      {asking && (
        <FinishPopup
          item={{ title: game.name, type, releaseDate: game.releaseDate, cover }}
          saved={status === STATUS.finished ? { at: game.mine!.finishedAt, precision: game.mine!.finishedPrecision } : null}
          onClose={() => setAsking(null)}
          onPick={f => void finish(f)}
        />
      )}
      {picking && (
        <CoverPicker
          covers={game.covers}
          type={type}
          currentId={game.mine?.coverAssetId ?? game.covers[0]?.id ?? null}
          onClose={() => setPicking(false)}
          // the default cover is stored as null, so picking it clears the column
          onPick={id => void saveCover(id === game.covers[0]?.id ? null : id)}
        />
      )}
      {confirming && (
        <ConfirmRemove title={game.name} hasReview={!!myReview} onCancel={() => setConfirming(false)} onConfirm={removeGame} />
      )}
      {/* fixed, so it reads the same wherever the page happens to be scrolled */}
      {favNote !== null && (
        <div role="status" className={TOAST}>
          <Heart size={16} on={favNote} className="shrink-0 text-coral" />
          <span>{game.name} {favNote ? 'added to' : 'removed from'} favourites</span>
          <button type="button" onClick={undoFav} className={UNDO}>Undo</button>
        </div>
      )}
    </Shell>
  );
}

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <>
    <dt className="capitalize text-ink/62">{label}</dt>
    <dd className="font-bold">{children}</dd>
  </>
);

/**
 * The soft half of a length limit: the field keeps taking what you type, and this
 * says how much of it will not post. Quiet until the end is in sight — a counter
 * sitting at 0 / 8000 is noise on a box most people put two sentences in — then brighter,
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
        className={`self-end text-micro font-bold tabular-nums ${past ? 'text-coral-soft' : 'text-ink/80'}`}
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

/** A request that came with the link is read once: coming back to this page is not asking again. */
const forget = (key: 'repost' | 'write') => {
  const h = window.history.state as { usr?: object } | null;
  window.history.replaceState({ ...h, usr: { ...h?.usr, [key]: undefined } }, '');
};

/** The whole series as one strip of covers, in reading order, with the book you are
 *  on marked. Stored in Postgres the first time somebody needed the series, so drawing
 *  this costs the source nothing; only opening a part nobody has added yet does. */
function Series({ mediaId, from, type, list, name, here, at }: {
  mediaId: number;
  /** This title's name, for the way back from the next one. */
  from: string;
  type: MediaType;
  list: GameDetail['series'];
  name: string | null;
  here: string | null;
  /** This title's number, for a version of a part that isn't the one listed (a remaster). */
  at: number | null;
}) {
  const navigate = useNavigate();
  const { ends } = useLooseEnds();
  const next = useNext({ title: from });
  const listed = list.some(b => b.externalId === here);
  const isHere = (b: { externalId: string; position: number | null }) => (listed ? b.externalId === here : b.position === at);
  // the open end this very strip belongs to, unless its next part is the page you are on
  const end = ends?.find(z => z.type === type && z.parts.length > 0 && z.parts.every(p => list.some(b => b.externalId === p.externalId)));
  const [opening, setOpening] = useState('');
  const [err, setErr] = useState('');
  const row = useRef<HTMLDivElement>(null);

  // a series runs to forty books: start the strip where the one you are on is in view
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[aria-current]');
    if (row.current && on) row.current.scrollLeft = on.offsetLeft - 180;
  }, []);

  async function open(b: GameDetail['series'][number]) {
    if (opening) return;
    setErr('');
    setOpening(b.externalId);
    try {
      navigate(`/${type}s/${await saveCatalogItem(type, b.externalId)}`, { state: { title: from } });
    } catch (e) {
      setErr(errText(e, `Could not open ${b.title}.`));
    } finally {
      setOpening('');
    }
  }

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <h2 className={HEAD}>
          {name ?? 'The series'} <span className="text-ink/62">{list.length}</span>
          {err && <span role="alert" className="ml-3 text-[14px] text-coral-soft">{err}</span>}
        </h2>
        {end && !isHere(end.next) && (
          <span className="flex items-center gap-3.5">
            <button type="button" onClick={() => void next.open(end)} className={QUIET_LINK}>Next up: {end.next.title}</button>
            <WantButton z={end} next={next} />
          </span>
        )}
      </div>
      {next.toast}
      <div ref={row} className="relative -mx-2 flex gap-[18px] overflow-x-auto p-2">
        {list.map(b => {
          const on = isHere(b);
          return (
            <button
              key={b.externalId}
              {...titled({ ...b, type, mediaId: on ? mediaId : null })}
              type="button"
              // the one you are looking at is the one place this cannot go
              disabled={on || !!opening}
              onClick={() => void open(b)}
              title={b.title}
              aria-label={`${b.title}${b.position === null ? '' : `, number ${b.position}`}`}
              aria-current={on ? 'page' : undefined}
              className={`relative w-37.5 shrink-0 rounded-md transition-transform duration-300 ${
                on ? 'outline-3 outline-offset-3 outline-coral' : 'not-disabled:cursor-pointer motion-safe:not-disabled:hover:-translate-y-1.5 disabled:cursor-wait'
              }`}
            >
              {b.cover ? (
                <Cover src={b.cover} alt={b.title} className="aspect-2/3 w-full rounded-md ring-1 ring-ink/13" />
              ) : (
                <span className="flex aspect-2/3 w-full items-center justify-center rounded-md border border-ink/10 bg-raised px-3 pb-5 text-center text-[15px] font-bold text-ink/70">
                  {b.title}
                </span>
              )}
              {opening === b.externalId && (
                <span className="absolute inset-0 flex items-center justify-center rounded-md bg-ground/70">
                  <Spinner label={`Opening ${b.title}`} />
                </span>
              )}
              {b.position !== null && (
                <b className="absolute bottom-[7px] right-[7px] h-6.5 rounded-md bg-ink px-2 text-[13px] leading-[26px] text-ink-inverse">
                  #{b.position}
                </b>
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
    <section>
      <div className="mb-5 flex items-center justify-between gap-5">
        <h2 className={HEAD}>Cast</h2>
        {list.length > CAST_PREVIEW && (
          <button type="button" onClick={() => setAll(a => !a)} className={EDGE}>{all ? 'Show less' : 'Full cast'}</button>
        )}
      </div>
      <div className="grid grid-cols-4 gap-6 max-[1180px]:grid-cols-3">
        {(all ? list : list.slice(0, CAST_PREVIEW)).map(c => (
          <div key={`${c.name}-${c.character ?? ''}`} className="flex min-w-0 items-center gap-4">
            {castPhoto(c.photo) ? (
              <img src={castPhoto(c.photo, 'w185')!} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-full object-cover" />
            ) : (
              <span aria-hidden className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-raised text-[22px] font-bold">
                {c.name.split(/\s+/).slice(0, 2).map(w => w[0] ?? '').join('').toUpperCase()}
              </span>
            )}
            <span className="min-w-0">
              <span className="block truncate text-[16px] font-bold" title={c.name}>{c.name}</span>
              {c.character && <span className="mt-0.5 block truncate text-[15px] text-ink/62" title={c.character}>{c.character}</span>}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Asked for only once it is about to be seen: the ranking takes the database seconds. */
function Similar({ mediaId, from }: { mediaId: number; from: string }) {
  const navigate = useNavigate();
  const [picks, setPicks] = useState<Pick[] | null>(null);
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!box.current) return;
    let alive = true;
    const io = new IntersectionObserver(
      seen => {
        if (!seen.some(e => e.isIntersecting)) return;
        io.disconnect();
        fetchPicks(mediaId, 'all')
          .then(p => alive && setPicks(p.slice(0, 6)))
          .catch(() => alive && setPicks([]));
      },
      { rootMargin: '400px' }
    );
    io.observe(box.current);
    return () => {
      alive = false;
      io.disconnect();
    };
  }, [mediaId]);

  if (picks && !picks.length) return null;
  return (
    <section ref={box} aria-busy={!picks}>
      <h2 className={`${HEAD} mb-5.5`}>Close to this</h2>
      <div className="grid grid-cols-6 gap-6 max-[1180px]:gap-4">
        {(picks ?? Array.from({ length: 6 }, () => null)).map((p, i) =>
          p ? (
            <button
              key={p.mediaId}
              {...titled(p)}
              type="button"
              onClick={() => navigate(`/${p.type}s/${p.mediaId}`, { state: { title: from } })}
              className="group min-w-0 cursor-pointer text-left"
            >
              <Cover
                src={p.cover}
                alt={p.title}
                className="aspect-3/4 w-full rounded-md ring-1 ring-ink/13 transition-transform duration-300 motion-safe:group-hover:-translate-y-1.5"
              />
              <span className="mt-2.5 block truncate text-[15px] font-bold" title={p.title}>{p.title}</span>
              <span className="mt-0.5 block truncate text-[13px] text-ink/62">{KIND[p.type]}, {p.match}%</span>
            </button>
          ) : (
            <Skeleton key={i} variant="cover" w="100%" delay={i * 0.05} />
          )
        )}
      </div>
    </section>
  );
}

/** Covers over the whole page. Picking one is the answer; there is nothing to confirm. */
function CoverPicker({ covers, type, currentId, onClose, onPick }: {
  covers: Asset[];
  type: MediaType;
  currentId: number | null;
  onClose: () => void;
  onPick: (id: number) => void;
}) {
  const panel = useDialog(true, onClose);
  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cover-picker-title"
      // under the title bar, so the window buttons stay in reach
      className="fixed inset-x-0 bottom-0 top-7 z-60 overflow-y-auto bg-ground/96 px-40 py-24 motion-safe:animate-[stFade_.18s_ease-out] max-[1180px]:px-8 max-[1180px]:py-10"
    >
      <div className="mb-8.5 flex items-center justify-between gap-5">
        <h2 id="cover-picker-title" className="text-[46px] font-bold leading-none tracking-[-0.035em]">Choose a cover</h2>
        <button type="button" onClick={onClose} className={EDGE}>Close</button>
      </div>
      {covers.length < 2 && <p className="mb-6 text-[16px] text-ink/62">There are no other covers for this one yet.</p>}
      <div className="grid grid-cols-5 gap-6">
        {covers.map((c, i) => (
          <button key={c.id} type="button" aria-pressed={c.id === currentId} onClick={() => onPick(c.id)} className="group min-w-0 cursor-pointer text-left">
            <Cover
              src={c.path}
              alt={`Cover ${i + 1}`}
              className={`${type === 'book' ? 'aspect-2/3' : 'aspect-3/4'} w-full rounded-md transition-transform duration-300 motion-safe:group-hover:-translate-y-1.5 ${
                c.id === currentId ? 'outline-3 outline-offset-3 outline-coral' : 'ring-1 ring-ink/13'
              }`}
            />
            <span className="mt-2.5 block truncate text-[15px] font-bold">{i ? c.name || `Cover ${i + 1}` : 'Default'}</span>
          </button>
        ))}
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

/** A friend left this very title: their note, and an answer while it waits. */
function LeftHere({ mediaId, onSaved }: { mediaId: number; onSaved: () => void }) {
  const { waiting, kept, mineOf } = useLeft();
  const { say, toast } = useSay();
  const here = (z: Left) => z.media.id === mediaId;
  const z = waiting.find(here) ?? kept.find(here);
  const c = z?.state === 'new' ? choices(z, mineOf(mediaId)) : null;
  return (
    <>
      {z && (
        <section aria-label={`From ${z.friend.username}`} className="flex flex-wrap items-center gap-x-7 gap-y-4">
          <Paper note={z.note}>{z.friend.username} left this for you</Paper>
          {c && (
            <span className="flex gap-2.5">
              <button type="button" onClick={() => void answerLeft(z, c.yes, say, onSaved)} className={EDGE}>{c.long}</button>
              <button type="button" onClick={() => void answerLeft(z, 'no', say, onSaved)} className={EDGE}>{c.no}</button>
            </span>
          )}
        </section>
      )}
      {toast}
    </>
  );
}

type OwnShelf = { id: number; name: string; description: string | null; private: boolean; items: number[] };

/** Your own shelves, and the way out of the library. The shelves are read when the menu
 *  opens, so what is written back is the list as it stands now. */
function MoreMenu({ userId, mediaId, onLeave, onRemove }: { userId: string; mediaId: number; onLeave: () => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const [shelves, setShelves] = useState<OwnShelf[]>([]);
  const [note, setNote] = useState('');
  const { trigger, menu, onKeyDown } = useMenu(open, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void supabase
      .from('shelves')
      .select('id, name, description, private, shelf_items(media_id, position)')
      .eq('user_id', userId)
      .order('position')
      .then(({ data }) => {
        if (!alive || !data) return;
        setShelves(data.map(s => ({
          id: s.id,
          name: s.name,
          description: s.description,
          private: !!s.private,
          items: [...(s.shelf_items ?? [])].sort((a, b) => a.position - b.position).map(i => i.media_id as number)
        })));
      });
    return () => {
      alive = false;
    };
  }, [open, userId]);

  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(''), 3200);
    return () => window.clearTimeout(t);
  }, [note]);

  async function toggle(s: OwnShelf) {
    setOpen(false);
    const on = s.items.includes(mediaId);
    try {
      await saveShelf({
        ...s,
        description: s.description ?? '',
        items: on ? s.items.filter(i => i !== mediaId) : [...s.items, mediaId]
      });
      setNote(on ? `Taken off ${s.name}` : `Added to ${s.name}`);
    } catch (e) {
      setNote(errText(e, 'Could not change that shelf.'));
    }
  }

  return (
    <div className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="More"
        onClick={() => setOpen(o => !o)}
        className={`${EDGE} w-10 !px-0`}
      >
        •••
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label="More" onKeyDown={onKeyDown} className={`${DROP} right-0 max-h-80 w-59 overflow-y-auto max-[1180px]:left-0 max-[1180px]:right-auto`}>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onLeave(); }} className={`${MENU_ROW} shrink-0`}>
            Leave it for a friend
          </button>
          {shelves.map(s => (
            <button key={s.id} type="button" role="menuitem" onClick={() => void toggle(s)} className={`${MENU_ROW} shrink-0`}>
              <span className="truncate">{s.items.includes(mediaId) ? 'Take off' : 'Add to'} {s.name}</span>
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onRemove();
            }}
            className={`${MENU_ROW} shrink-0`}
          >
            Remove from library
          </button>
        </div>
      )}
      {note && <div role="status" className={`${TOAST} pr-4`}>{note}</div>}
    </div>
  );
}

function StatusMenu({ value, type, onPick, onRemove, disabled, options, small }: {
  value: Status | null;
  type: MediaType;
  onPick: (s: Status) => void;
  /** Offers to take it off your shelves altogether. */
  onRemove?: () => void;
  disabled?: boolean;
  options?: Status[];
  small?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { trigger, menu, onKeyDown } = useMenu(open, () => setOpen(false));
  return (
    <div className="relative shrink-0">
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        className={`${EDGE} !px-3.5 ${small ? 'h-8 rounded-control' : ''}`}
      >
        <span className="h-2 w-2 rounded-[2px]" style={{ background: value ? STATUS_META[value].dot : 'rgba(244,239,234,.25)' }} />
        {value ? statusLabel(value, type) : 'Add to shelf'}
        <ChevronDown size={12} />
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label="Set status" onKeyDown={onKeyDown} className={`${DROP} left-0`}>
          <StatusOptions
            value={value}
            type={type}
            options={options ?? STATUS_ORDER}
            onPick={s => {
              setOpen(false);
              onPick(s);
            }}
          />
          {onRemove && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onRemove();
              }}
              className={`${MENU_ROW} pl-7.5`}
            >
              Remove from shelves
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** The page's own layout in grey blocks. */
function MediaSkeleton() {
  let n = 0;
  const d = () => n++ * 0.04;
  return (
    <div className="flex flex-col gap-[var(--gap)]">
      <div className="md-cols">
        <Skeleton w="100%" variant="cover" r={8} delay={d()} />
        <div>
          <div className="flex h-[calc(var(--band)-var(--top))] flex-col justify-end gap-3.5 pb-8.5">
            <Skeleton variant="text" w={180} delay={d()} />
            <Skeleton h={76} w="62%" delay={d()} />
            <Skeleton h={18} w="44%" delay={d()} />
          </div>
          <div className="flex gap-3.5 pb-[18px] pt-6.5">
            {[126, 250, 172].map(w => <Skeleton key={w} w={w} h={40} r={8} delay={d()} />)}
          </div>
          <Skeleton w={230} h={18} className="my-3" delay={d()} />
          <div className="mt-6.5 grid grid-cols-2 gap-x-12 gap-y-[18px]">
            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} variant="text" w="100%" delay={d()} />)}
          </div>
        </div>
      </div>
      <div className="md-cols">
        <Skeleton h={160} delay={d()} />
        <Skeleton h={160} delay={d()} />
      </div>
    </div>
  );
}

function Shell({ cover, onBack, type, to, children }: {
  cover?: string | null;
  onBack: () => void;
  /** Picks the rail's accent dot. */
  type: MediaType;
  /** Where the rail actually goes, so it cannot promise a page it will not open. */
  to: string;
  children: React.ReactNode;
}) {
  return (
    <div className="md relative min-h-full bg-ground text-ink">
      <div aria-hidden className="absolute inset-x-0 top-0 h-[var(--band)] overflow-hidden">
        {cover !== undefined && <CoverTint src={cover} />}
      </div>

      {/* The rail is pinned to the scroll viewport, which starts under the title bar and
          the top bar. A zero-height sticky wrapper keeps it out of the layout flow. */}
      <div className="sticky top-0 z-30 h-0">
        <button
          type="button"
          onClick={onBack}
          aria-label={`Back to ${to}`}
          className="group flex h-[calc(100vh-28px-var(--bar-h))] w-[var(--rail)] cursor-pointer flex-col items-center justify-between border-r border-ink/9 bg-[#171314] py-5.5 text-ink/80 transition-colors hover:bg-[#221c1d] hover:text-white"
        >
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="transition-transform duration-300 motion-safe:group-hover:-translate-x-1">
            <path d="M20 12H5M11 5.5L4.5 12l6.500 6.500" />
          </svg>
          <b className="max-h-[calc(100%-64px)] rotate-180 truncate text-[14px] tracking-[.03em] [writing-mode:vertical-rl]">Back to {to}</b>
          <span className="h-2 w-2 rounded-[2px]" style={{ background: `var(--color-${type}s)` }} />
        </button>
      </div>

      <div className="relative ml-[var(--rail)]">
        <div className="mx-auto max-w-[1720px] px-[var(--px)] pb-22 pt-[var(--top)]">{children}</div>
      </div>
    </div>
  );
}
