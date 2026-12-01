import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { supabase } from '@/lib/supabaseClient';
import {
  STATUS,
  STATUS_META,
  cacheCover,
  deleteReview,
  errText,
  fetchGameDetail,
  saveReview,
  setShelfState,
  shelveMedia
} from '@/features/library/api';
import type { Asset, GameDetail, Status } from '@/features/library/api';

const STATUS_ORDER: Status[] = [
  STATUS.inProgress,
  STATUS.finished,
  STATUS.shelved,
  STATUS.gaveUp
];
// the design shows these two roles only, in this order
const CREDIT_ROLES = ['developer', 'publisher'];
const CORAL =
  'h-10 cursor-pointer rounded-[4px] bg-[#FF7171] px-[18px] text-[14px] font-bold text-[#1A0B0B] hover:bg-[#FF8585]';
const PANEL = 'rounded-md border border-white/8 bg-[#120E10]/62';
const HEAD = 'text-[22px] font-bold';
// rgba() inside an arbitrary value makes Tailwind drop the rule, so the ring is hex-alpha
const FIELD =
  'bg-[#161212] text-[15px] text-white outline-none rounded-[4px] border border-[#2E2828] ' +
  'transition-[border-color,box-shadow] duration-150 placeholder:text-[#6F6868] ' +
  'focus:border-[#FF7171] focus:shadow-[0_0_0_3px_#FF717138]';
const AVATAR_BG = ['#F5C451', '#5B9BFF', '#FF7171', '#7BD88F', '#C9A0FF'];
// only states that say something about having played it belong on a review
const ON_REVIEW: Status[] = [STATUS.inProgress, STATUS.finished, STATUS.gaveUp];
const SPOILER_BADGE =
  'w-fit rounded-[4px] border border-[#FF717140] bg-[#FF717124] px-2 py-0.5 ' +
  'text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#FF8A8A]';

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
  <span style={{ fontSize: size, letterSpacing: 1 }} className="leading-none" aria-label={`${n} of 5`}>
    {[1, 2, 3, 4, 5].map(i => (
      <span key={i} style={{ color: i <= n ? '#F5C451' : 'rgba(255,255,255,.22)' }}>★</span>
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
  const [draft, setDraft] = useState({ title: '', body: '', spoiler: false });
  const [draftErr, setDraftErr] = useState('');
  const [revealed, setRevealed] = useState<number[]>([]);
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

  if (err) return <Shell onBack={back}><p className="text-[15px] text-[#FF8A8A]">{err}</p></Shell>;
  if (!game) return <Shell onBack={back}><div className="h-40" /></Shell>;

  const myReview = game.reviews.find(r => r.user_id === userId) ?? null;
  const rating = myReview?.rating ?? 0;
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

  const counts = [5, 4, 3, 2, 1].map(n => game.reviews.filter(r => r.rating === n).length);
  const avg = game.reviews.length
    ? game.reviews.reduce((sum, r) => sum + r.rating, 0) / game.reviews.length
    : 0;

  const openCompose = () => {
    setDraft({
      title: myReview?.title ?? '',
      body: myReview?.body ?? '',
      spoiler: myReview?.spoiler ?? false
    });
    setComposing(true);
  };

  // optimistic: the control should move under the cursor, not after a round-trip
  const patchMine = async (patch: { status?: Status; favourited?: boolean }) => {
    const before = game.mine;
    setSaveErr('');
    setGame({
      ...game,
      mine: { status: STATUS.notStarted, favourited: false, coverAssetId: null, ...before, ...patch }
    });
    try {
      await setShelfState(userId, mediaId, patch);
    } catch (e) {
      setGame({ ...game, mine: before });
      setSaveErr(errText(e, 'Could not save that.'));
    }
  };

  async function pickRating(n: number) {
    const next = n === rating ? 0 : n;
    setSaveErr('');
    try {
      if (next === 0) await deleteReview(userId, mediaId);
      else
        await saveReview(userId, mediaId, {
          rating: next,
          title: myReview?.title,
          body: myReview?.body,
          contains_spoiler: myReview?.spoiler ?? false
        });
      await load(userId);
    } catch (e) {
      setSaveErr(errText(e, 'Could not save your rating.'));
    }
  }

  async function saveCover(assetId: number | null) {
    const before = game!.mine;
    setPicking(false);
    setSaveErr('');
    setGame({
      ...game!,
      mine: { status: STATUS.notStarted, favourited: false, ...before, coverAssetId: assetId }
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
    if (!rating) return setDraftErr('Pick a star rating above first.');
    try {
      await saveReview(userId, mediaId, {
        rating,
        title: draft.title || null,
        body: draft.body || null,
        contains_spoiler: draft.spoiler
      });
      if (!game!.mine?.status || game!.mine.status === STATUS.notStarted) {
        await setShelfState(userId, mediaId, { status: STATUS.finished });
      }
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
            <img src={cover} alt="" className="w-full rounded-md shadow-[0_30px_70px_rgba(0,0,0,.6)]" />
          ) : (
            <div className="aspect-3/4 w-full rounded-md bg-white/6" />
          )}
          {shelved && game.covers.length > 0 && (
            <button
              type="button"
              onClick={() => setPicking(true)}
              className="flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-[4px] border border-white/16 bg-[#120E10]/70 text-[13px] font-bold backdrop-blur-[10px] hover:bg-[#282024]/90"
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
          <h1 className="text-[64px] font-extrabold leading-none tracking-[-0.02em]">{game.name}</h1>
          {meta && <div className="text-[15px] text-white/72">{meta}</div>}

          <div className="flex flex-wrap items-baseline gap-2">
            {avg > 0 && (
              <>
                <span className="text-[32px] font-extrabold">{avg.toFixed(1)}</span>
                <Stars n={Math.round(avg)} size={18} />
              </>
            )}
            <span className="text-[13px] text-[#B7AEAE]">
              {game.reviews.length} {game.reviews.length === 1 ? 'review' : 'reviews'} here
              {game.externalRatingCount
                ? ` · ${game.externalRatingCount} ratings on ${game.externalSource ?? 'IGDB'}`
                : ''}
            </span>
          </div>

          {/* action bar */}
          <div className="mt-1.5 flex flex-wrap items-center gap-5 rounded-md border border-white/8 bg-[#120E10]/70 p-4 backdrop-blur-[14px]">
            <StatusMenu
              value={game.mine?.status ?? null}
              disabled={!shelved}
              onPick={status => patchMine({ status })}
            />

            <div
              className={`flex shrink-0 items-center gap-2.5 ${composing || untouched ? 'opacity-40' : ''}`}
              title={untouched ? 'Set a status before rating this' : undefined}
            >
              <span className="whitespace-nowrap text-[13px] text-[#B7AEAE]">Your rating</span>
              <div className="flex gap-0.5" onMouseLeave={() => setHover(0)}>
                {[1, 2, 3, 4, 5].map(n => (
                  <button
                    key={n}
                    type="button"
                    disabled={composing || untouched}
                    aria-label={`${n} stars`}
                    onMouseEnter={() => setHover(n)}
                    onClick={() => pickRating(n)}
                    className="h-8 w-[30px] text-[24px] leading-none transition-transform duration-100 not-disabled:cursor-pointer not-disabled:hover:scale-112 disabled:cursor-not-allowed"
                    style={{
                      color:
                        n <= (composing || untouched ? rating : hover || rating)
                          ? '#F5C451'
                          : 'rgba(255,255,255,.22)'
                    }}
                  >
                    ★
                  </button>
                ))}
              </div>
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-2.5">
              {shelved && (
                <button
                  type="button"
                  aria-label="Favourite"
                  onClick={() => patchMine({ favourited: !game.mine?.favourited })}
                  className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[4px] border transition-colors"
                  style={
                    game.mine?.favourited
                      ? { background: '#FF717124', borderColor: '#FF717180', color: '#FF7171' }
                      : { borderColor: 'rgba(255,255,255,.16)', color: 'rgba(255,255,255,.6)' }
                  }
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill={game.mine?.favourited ? 'currentColor' : 'none'}
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinejoin="round"
                  >
                    <path d="M12 20.5s-7.5-4.6-9.3-9.4C1.4 7.6 3.6 4 7.2 4c2 0 3.6 1.1 4.8 2.8C13.2 5.1 14.8 4 16.8 4c3.6 0 5.8 3.6 4.5 7.1-1.8 4.8-9.3 9.4-9.3 9.4z" />
                  </svg>
                </button>
              )}
              {shelved ? (
                <button
                  type="button"
                  onClick={openCompose}
                  disabled={untouched}
                  title={untouched ? 'Set a status before reviewing this' : undefined}
                  className={`${CORAL} whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-[#FF7171]`}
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
          {saveErr && <p className="text-[13px] text-[#FF8A8A]">{saveErr}</p>}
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
                className="aspect-video w-85 shrink-0 rounded-[4px] border border-white/8 object-cover"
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
              <p className="text-pretty text-[16px] leading-[1.6] text-white/85">{game.description}</p>
            )}
            {game.summary && (
              <p className="text-pretty text-[15px] leading-[1.6] text-white/65">{game.summary}</p>
            )}
            {!game.description && !game.summary && (
              <p className="text-[15px] leading-[1.6] text-white/45">No description on file for this one.</p>
            )}
          </section>

          {game.themes.length > 0 && (
            <section className="flex flex-col gap-3.5">
              <h2 className={HEAD}>Themes</h2>
              <div className="flex flex-col gap-3">
                {game.themes.map(t => (
                  <div key={t.name} className="grid items-center gap-3.5 [grid-template-columns:160px_1fr_44px]">
                    <span className="truncate text-[14px] font-semibold">{t.name}</span>
                    <span className="h-1.5 overflow-hidden rounded-[1px] bg-white/8">
                      <span
                        className="block h-full rounded-[1px] bg-[#5B9BFF]"
                        style={{ width: `${Math.round(t.accuracy * 100)}%` }}
                      />
                    </span>
                    <span className="text-right text-[13px] tabular-nums text-[#B7AEAE]">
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
                    <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#B7AEAE]">
                      {c.role}
                    </span>
                    <span className="text-[15px] font-bold">{c.name}</span>
                  </div>
                ))}
              </div>
              {game.releaseDate && (
                <div className="text-[14px] text-[#B7AEAE]">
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
            <h2 className={HEAD}>Reviews</h2>
            <span className="text-[14px] text-[#B7AEAE]">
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
                    className="grid items-center gap-2.5 text-[13px] text-[#B7AEAE] [grid-template-columns:28px_1fr_44px]"
                  >
                    <span>{n} ★</span>
                    <span className="h-2 overflow-hidden rounded-[1px] bg-white/8">
                      <span className="block h-full rounded-[1px] bg-[#F5C451]" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="text-right tabular-nums">{pct}%</span>
                  </div>
                );
              })}
            </div>
          )}

          {game.reviews.length === 0 && !composing && (
            <div className="flex flex-col items-center gap-2 rounded-md border-[1.5px] border-dashed border-white/16 bg-[#0E0C10]/50 px-5 py-8 text-center">
              <span className="text-[16px] font-bold">No reviews yet</span>
              <span className="text-pretty text-[14px] text-[#B7AEAE]">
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
              className="flex flex-col gap-3 rounded-md border border-[#FF7171]/35 bg-[#120E10]/80 p-4"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-[15px] font-bold">Your review</span>
                <Stars n={rating} size={16} />
              </div>
              <input
                value={draft.title}
                onChange={e => setDraft({ ...draft, title: e.target.value })}
                placeholder="Title (optional)"
                className={`${FIELD} h-11 px-3`}
              />
              <textarea
                value={draft.body}
                onChange={e => setDraft({ ...draft, body: e.target.value })}
                placeholder="What stuck with you?"
                rows={4}
                className={`${FIELD} resize-y p-3 leading-[1.5]`}
              />
              <label className="flex w-fit cursor-pointer select-none items-center gap-2.5 text-[13px] text-[#D6D0D0]">
                <input
                  type="checkbox"
                  checked={draft.spoiler}
                  onChange={e => setDraft({ ...draft, spoiler: e.target.checked })}
                  className="h-4 w-4 cursor-pointer rounded-sm accent-[#FF7171]"
                />
                Contains spoilers
              </label>
              {draftErr && <span className="text-[13px] text-[#FF8A8A]">{draftErr}</span>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setComposing(false);
                    setDraftErr('');
                  }}
                  className="h-10 cursor-pointer rounded-[4px] border border-white/16 px-4 text-[14px] font-semibold hover:bg-white/6"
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
            <div className="flex flex-col gap-3">
              {[...game.reviews]
                .sort((a, b) => Number(b.user_id === userId) - Number(a.user_id === userId))
                .map(r => (
                  <article
                    key={r.id}
                    className={`${PANEL} flex flex-col gap-2.5 p-4 ${
                      r.user_id === userId ? '!border-[#FF7171]/40' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      {r.avatar ? (
                        <img src={r.avatar} alt="" className="h-8.5 w-8.5 shrink-0 rounded-[4px] object-cover" />
                      ) : (
                        <span
                          className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-[4px] text-[14px] font-extrabold text-[#1A0B0B]"
                          style={{ background: AVATAR_BG[r.username.charCodeAt(0) % AVATAR_BG.length] }}
                        >
                          {r.username[0]?.toUpperCase()}
                        </span>
                      )}
                      <span className="flex min-w-0 flex-1 flex-col gap-px">
                        <span className="truncate text-[14px] font-bold">{r.username}</span>
                        <span className="text-[12px] text-[#B7AEAE]">
                          {new Date(r.created_at).toLocaleDateString()}
                          {r.progress && ON_REVIEW.includes(r.progress) && (
                            <>
                              {' · '}
                              <span style={{ color: STATUS_META[r.progress].dot }}>
                                {STATUS_META[r.progress].label}
                              </span>
                            </>
                          )}
                        </span>
                      </span>
                      <Stars n={r.rating} size={15} />
                    </div>
                    {r.spoiler && <span className={SPOILER_BADGE}>Spoiler</span>}
                    {r.spoiler && !revealed.includes(r.id) ? (
                      <button
                        type="button"
                        onClick={() => setRevealed([...revealed, r.id])}
                        className="cursor-pointer rounded-[4px] border border-dashed border-white/14 px-4 py-5 text-center text-[14px] text-[#9CC3FF] transition-colors hover:border-white/28 hover:bg-white/4"
                      >
                        This review contains spoilers. Click to reveal.
                      </button>
                    ) : (
                      <>
                        {r.title && <div className="text-[16px] font-bold">{r.title}</div>}
                        {r.body && (
                          <div className="text-pretty text-[14px] leading-[1.55] text-white/82">{r.body}</div>
                        )}
                      </>
                    )}
                  </article>
                ))}
            </div>
          )}
        </section>
      </div>
    </Shell>
  );
}

function Trailers({ list }: { list: Asset[] }) {
  const [featured, setFeatured] = useState(0);
  const [offset, setOffset] = useState(0);
  const [playing, setPlaying] = useState<number | null>(null);

  const paged = list.length > 4;
  const total = list.length * ROW_H + (list.length - 1) * 10;
  const maxOffset = Math.max(0, list.length - 3);
  // the last row ends flush with the bottom instead of over-scrolling
  const shift = paged ? Math.min(offset * STEP, Math.max(0, total - VIEW_H)) : 0;

  useEffect(() => {
    if (playing === null) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPlaying(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playing]);

  const Bar = ({ dir }: { dir: -1 | 1 }) => (
    <button
      type="button"
      aria-label={dir < 0 ? 'Scroll up' : 'Scroll down'}
      onClick={() => setOffset(o => Math.min(maxOffset, Math.max(0, o + dir * 2)))}
      className="flex h-[34px] w-full cursor-pointer items-center justify-center rounded-[4px] border border-white/16 bg-[#120E10]/70 text-white/70 hover:border-[#FF7171] hover:bg-[#FF71711F] hover:text-[#FF7171]"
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
        Trailers <span className="text-[14px] font-normal text-[#B7AEAE]">{list.length}</span>
      </h2>

      <div className="grid items-start gap-4 [grid-template-columns:minmax(0,2fr)_minmax(0,1fr)]">
        <button
          type="button"
          onClick={() => setPlaying(featured)}
          className="relative aspect-video w-full cursor-pointer overflow-hidden rounded-[4px] border border-white/8 hover:border-white/30"
        >
          <Thumb url={hero.path} big className="h-full w-full object-cover" />
          <span className="absolute left-1/2 top-1/2 flex h-18 w-18 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[#FF7171] shadow-[0_12px_30px_rgba(0,0,0,.5)]">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="#111"><path d="M8 5v14l11-7z" /></svg>
          </span>
          <span
            className="absolute inset-x-0 bottom-0 flex flex-col items-start gap-1 px-[18px] pb-4 pt-10 text-left"
            style={{ background: 'linear-gradient(transparent, rgba(0,0,0,.75))' }}
          >
            <span className="text-[18px] font-bold">{trailerName(hero, featured)}</span>
            <span className="text-[13px] text-white/70">YouTube · {featured + 1} of {list.length}</span>
          </span>
        </button>

        <div className="flex flex-col gap-2.5">
          {paged && (offset > 0 ? <Bar dir={-1} /> : <div className="h-[34px] shrink-0" />)}
          <div style={paged ? { height: VIEW_H, overflow: 'hidden' } : undefined}>
            <div
              className="flex flex-col gap-2.5"
              style={{ transform: `translateY(-${shift}px)`, transition: 'transform .35s cubic-bezier(.2,.7,.2,1)' }}
            >
              {list.map((t, i) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFeatured(i)}
                  style={{ height: ROW_H }}
                  className={`flex shrink-0 cursor-pointer items-center gap-3 rounded-[4px] border p-1.5 text-left ${
                    i === featured ? 'border-[#FF7171] bg-[#FF7171]/8' : 'border-white/6 hover:bg-white/6'
                  }`}
                >
                  <span className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-[3px]">
                    <Thumb url={t.path} className="h-full w-full object-cover" />
                    <span className="absolute left-1/2 top-1/2 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/60">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="#fff"><path d="M8 5v14l11-7z" /></svg>
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-bold">{trailerName(t, i)}</span>
                    <span className="block text-[12px] text-[#B7AEAE]">YouTube</span>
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
            onClick={e => e.stopPropagation()}
            className="flex w-full flex-col gap-3"
            style={{ maxWidth: 'min(1100px, calc((100vh - 140px) * 16 / 9))' }}
          >
            <div className="flex items-center gap-4">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[18px] font-bold">{trailerName(list[playing], playing)}</span>
                <span className="block text-[13px] text-[#B7AEAE]">YouTube · {playing + 1} of {list.length}</span>
              </span>
              <button
                type="button"
                onClick={() => setPlaying(null)}
                aria-label="Close"
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/8 text-[16px] hover:bg-white/16"
              >
                ✕
              </button>
            </div>
            <iframe
              title={trailerName(list[playing], playing)}
              src={`https://www.youtube-nocookie.com/embed/${ytId(list[playing].path)}?autoplay=1&rel=0`}
              className="aspect-video w-full rounded-[4px]"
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-[#050405]/78 p-6 backdrop-blur-[6px]"
      onClick={onClose}
    >
      <div
        onClick={e => e.stopPropagation()}
        className="flex w-full max-w-[820px] flex-col rounded-md border border-white/10 bg-[#141012] shadow-[0_30px_80px_rgba(0,0,0,.7)]"
        style={{ maxHeight: 'calc(100vh - 48px)' }}
      >
        <div className="flex items-start gap-4 border-b border-white/8 px-6 pb-[18px] pt-[22px]">
          <div className="min-w-0 flex-1">
            <h3 className="text-[20px] font-bold">Choose a cover</h3>
            <p className="mt-1 text-[14px] text-[#B7AEAE]">
              {covers.length > 1
                ? `Every cover saved for ${title}. Only you see the one you pick.`
                : 'No other covers are saved for this game yet.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/8 text-[16px] hover:bg-white/16"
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
              style={pending === c.id ? { outline: '2px solid #FF7171', outlineOffset: 3 } : undefined}
            >
              <img src={c.path} alt="" className="aspect-3/4 w-full rounded-[4px] object-cover" />
              {c.id === currentId && (
                <span className="absolute left-1.5 top-1.5 rounded-[3px] bg-black/75 px-1.5 py-0.5 text-[10px] font-bold uppercase">
                  Current
                </span>
              )}
              {pending === c.id && (
                <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#FF7171] text-[13px] font-bold text-[#111]">
                  ✓
                </span>
              )}
              <span className="mt-2 block truncate text-[14px] font-bold">{c.name || `Cover ${i + 1}`}</span>
              <span className="block text-[12px] text-[#B7AEAE]">{i === 0 ? 'Default' : 'Alternative'}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 border-t border-white/8 px-6 py-4">
          <button
            type="button"
            onClick={() => setPending(covers[0]?.id ?? null)}
            className="cursor-pointer whitespace-nowrap text-[13px] font-semibold text-[#B7AEAE] hover:text-white"
          >
            Reset to default
          </button>
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-[38px] cursor-pointer whitespace-nowrap rounded-[4px] border border-white/16 px-4 text-[13px] font-semibold hover:bg-white/6"
            >
              Cancel
            </button>
            <button
              type="button"
              // the default cover is stored as null, so a reset clears the column
              onClick={() => onSave(pending === covers[0]?.id ? null : pending)}
              className="h-[38px] cursor-pointer whitespace-nowrap rounded-[4px] bg-[#FF7171] px-4 text-[13px] font-extrabold text-[#111] hover:bg-[#FF8585]"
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
  disabled
}: {
  value: Status | null;
  onPick: (s: Status) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);

  // adding is the details page's own button; until then there is no shelf row to set
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const current = value ? STATUS_META[value] : null;

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={disabled ? 'Add this game first' : undefined}
        onClick={() => setOpen(o => !o)}
        className="flex h-[38px] min-w-42 items-center gap-2.5 rounded-[4px] border border-white/16 bg-white/6 pl-3.5 pr-3 text-[13px] font-bold transition-colors not-disabled:cursor-pointer not-disabled:hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span
          className="h-2 w-2 shrink-0 rounded-[2px]"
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
            role="listbox"
            className="absolute left-0 top-11 z-50 flex min-w-full flex-col gap-0.5 rounded-md border border-white/12 bg-[#1A1416] p-1 shadow-[0_16px_40px_rgba(0,0,0,.55)]"
          >
            {STATUS_ORDER.map(s => {
              const on = s === value;
              return (
                <button
                  key={s}
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => {
                    onPick(s);
                    setOpen(false);
                  }}
                  className={`flex h-9 cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-[4px] px-2.5 text-[13px] font-semibold hover:bg-white/8 ${
                    on ? 'bg-white/8' : ''
                  }`}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-[2px]"
                    style={{ background: STATUS_META[s].dot }}
                  />
                  <span className="mr-auto">{STATUS_META[s].label}</span>
                  {on && <span className="text-[#FF7171]">✓</span>}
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
    <div className="relative min-h-full bg-[#0B0909] font-['Segoe_UI',system-ui,sans-serif] text-white">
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
                'linear-gradient(180deg, rgba(11,9,9,.2) 0%, rgba(11,9,9,.75) 60%, #0B0909 100%)'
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
          className="group flex h-[calc(100vh-28px)] w-16 cursor-pointer flex-col items-center justify-between border-r border-white/8 bg-[#0A080A]/72 py-7 text-white/78 backdrop-blur-[14px] transition-[width,background-color,color] duration-250 ease-[cubic-bezier(.65,0,.35,1)] hover:w-21 hover:bg-[#FF71711F] hover:text-[#FF7171]"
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
          <span className="whitespace-nowrap text-[12px] font-bold uppercase tracking-[0.32em] [writing-mode:vertical-rl] [transform:rotate(180deg)]">
            Back to Games
          </span>
          <span className="h-1.5 w-1.5 bg-[#5B9BFF] transition-colors group-hover:bg-[#FF7171]" />
        </button>
      </div>

      <div className="relative mx-auto flex max-w-[1240px] flex-col gap-12 pb-24 pl-28 pr-12 pt-14">
        {children}
      </div>
    </div>
  );
}
