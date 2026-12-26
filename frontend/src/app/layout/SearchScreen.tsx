/**
 * The main search: every game, movie and book in our own database, over the whole
 * window. "Search deeper" asks IGDB, TMDB and Hardcover instead, side by side, so one
 * slow or broken service never holds up the other two.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Cover, GHOST, MENU, Spinner } from '@/components/controls';
import { Check, ChevronDown } from '@/components/icons';
import { closeOnFocusOut, useDialog, useMenu } from '@/components/overlay';
import {
  STATUS, cachedLibrary, fetchLibrary, onLibraryChange, releaseState, removeFromLibrary,
  saveCatalogItem, searchMedia, setShelfState
} from '@/features/library/api';
import type { Finish, MediaType, SearchHit, Status } from '@/features/library/api';
import {
  NO_FILTERS, STATUS_FILTERS, YEARS, keepRecent, narrow, readRecent, searchCatalog, statusCount
} from '@/features/library/catalogSearch';
import type { CatalogPage, Filters } from '@/features/library/catalogSearch';
import { statusLabel, year } from '@/features/library/labels';
import { FinishDialog } from '@/features/library/FinishDialog';
import { canUnlove, love, lovedOf, unlove } from '@/features/library/love';
import { LovedPlaces } from '@/features/discover/LovedPlaces';
import { DISCOVER_AT } from '@/features/home/homeData';
import { retryAfter, useNet } from '@/lib/netStatus';
import { supabase } from '@/lib/supabaseClient';
import type { OpenSearch } from './openAdd';
import { InAddons, useSearchable } from '@/features/addons/InSearch';
import { MENU_SAVED, openedHere, titled } from '@/features/library/menuTag';
import type { MenuSaved } from '@/features/library/menuTag';

const KINDS: MediaType[] = ['game', 'movie', 'book'];
const ONE: Record<MediaType, string> = { game: 'Game', movie: 'Movie', book: 'Book' };
const MANY: Record<MediaType, string> = { game: 'Games', movie: 'Movies', book: 'Books' };
const SORTS: [Filters['sort'], string][] = [['best', 'Best match'], ['new', 'Newest'], ['old', 'Oldest'], ['az', 'Title']];
const PAGE = 80;
const SLOW_MS = 8000;
const GIVE_UP_MS = 20000;
const SMALL = 'h-8 cursor-pointer whitespace-nowrap rounded-control border border-white/20 px-2.5 text-meta font-bold transition-colors hover:border-white hover:bg-white hover:text-ground';
const BIG = 'h-12 cursor-pointer rounded-card px-7 text-lead font-bold transition-colors';

/** One title in either list. `ref` is what saving and opening need to know about it. */
type Row = {
  key: string;
  /** Only in our own database's results. */
  id?: number;
  type: MediaType;
  externalId: string | null;
  title: string;
  year: string | null;
  by: string | null;
  cover: string | null;
  releaseDate: string | null;
  status: Status | null;
  mediaId: () => Promise<number>;
};
type Save = { s: 'saving' | 'saved' | 'fail'; go?: () => void };

export default function SearchScreen({ start, onClose }: { start: OpenSearch; onClose: () => void }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { offline } = useNet();
  const [text, setText] = useState(start.query.slice(0, 100));
  const [f, setF] = useState<Filters>({ ...NO_FILTERS, type: start.type });
  const [deep, setDeep] = useState(false);
  const [inAddons, setInAddons] = useState(false);
  const addons = useSearchable();
  const [openId, setOpenId] = useState<string | null>(null);
  const [uid, setUid] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [saves, setSaves] = useState<Record<string, Save | null>>({});
  /** What was changed here, ahead of either list being asked again. */
  const [mine, setMine] = useState<Record<string, Status | null>>({});
  const [finishing, setFinishing] = useState<Row | null>(null);
  const [shelf, setShelf] = useState(cachedLibrary);
  useEffect(() => onLibraryChange(() => setShelf(cachedLibrary())), []);
  // the right-click menu shelves things too
  useEffect(() => {
    const on = (e: Event) => {
      const { id, ext, type } = (e as CustomEvent<MenuSaved>).detail;
      const status = cachedLibrary().find(i => i.mediaId === id)?.status ?? null;
      setMine(m => ({ ...m, [`id:${id}`]: status, ...(ext && { [`${type}:${ext}`]: status }) }));
    };
    window.addEventListener(MENU_SAVED, on);
    return () => window.removeEventListener(MENU_SAVED, on);
  }, []);
  const loved = useMemo(() => (start.love ? lovedOf(shelf) : []), [start.love, shelf]);
  const input = useRef<HTMLInputElement>(null);
  const alive = useRef(true);

  // Esc backs out one layer at a time
  const back = () => (finishing ? setFinishing(null) : openId ? setOpenId(null) : onClose());
  const panel = useDialog(true, back);

  useEffect(() => {
    alive.current = true;
    input.current?.focus();
    void supabase.auth.getSession().then(({ data }) => {
      const id = data.session?.user.id;
      if (!id || !alive.current) return;
      setUid(id);
      setRecent(readRecent(id));
      void fetchLibrary(id).catch(() => {}); // the deeper lists only lose their "on your shelf" labels
    });
    return () => { alive.current = false; };
  }, []);

  const q = text.replace(/\s+/g, ' ').trim();
  const filtered = !!(f.type || f.status || f.year || f.theme);
  const idle = !q && !filtered && f.sort === 'best';
  const main = useMain(q, f, !deep && !inAddons && !idle && !offline);

  const remember = () => {
    keepRecent(uid, text);
    setRecent(readRecent(uid));
  };
  const goDeep = () => {
    if (!q) return;
    remember();
    setOpenId(null);
    setDeep(true);
    input.current?.focus();
  };
  const change = (p: Partial<Filters>) => setF(was => ({ ...was, ...p }));

  // ------------------------------------------------------------ saving

  const setSave = (key: string, v: Save | null) =>
    alive.current && setSaves(was => ({ ...was, [key]: v }));

  const save = async (row: Row, status: Status, finish?: Finish, rating?: number | null) => {
    const again = () => void save(row, status, finish, rating);
    if (!uid) return setSave(row.key, { s: 'fail', go: again });
    setSave(row.key, { s: 'saving' });
    try {
      const id = await row.mediaId();
      await setShelfState(uid, id, finish ? { status, finished: finish, ...(rating && { rating }) } : { status });
      setMine(m => ({ ...m, [row.key]: status }));
      const undo = async () => {
        setSave(row.key, { s: 'saving' });
        try {
          await removeFromLibrary(uid, id);
          setMine(m => ({ ...m, [row.key]: null }));
          setSave(row.key, null);
        } catch {
          setSave(row.key, { s: 'fail', go: () => void undo() });
        }
      };
      const done: Save = { s: 'saved', go: () => void undo() };
      setSave(row.key, done);
      setTimeout(() => {
        // someone reaching for Undo with the keyboard keeps it
        if ((document.activeElement as HTMLElement | null)?.dataset.undo === row.key) return;
        if (alive.current) setSaves(was => (was[row.key] === done ? { ...was, [row.key]: null } : was));
      }, 6000);
    } catch (e) {
      console.error('[RateAnything] could not add', row.title, e);
      setSave(row.key, { s: 'fail', go: again });
    }
  };

  const lovedId = (row: Row) =>
    loved.find(i => row.key === `id:${i.mediaId}` || (i.type === row.type && !!row.externalId && i.externalId === row.externalId))?.mediaId;

  /** "I love it", and pressing it again takes back what it did. */
  const toggleLove = async (row: Row) => {
    const on = lovedId(row);
    if (on !== undefined && !canUnlove(on)) return;
    setSave(row.key, { s: 'saving' });
    try {
      await (on === undefined ? love(await row.mediaId()) : unlove(on));
      setSave(row.key, null);
    } catch (e) {
      console.error('[RateAnything] could not save', row.title, e);
      setSave(row.key, { s: 'fail', go: () => void toggleLove(row) });
    }
  };

  const open = async (row: Row) => {
    if (start.love) return releaseState(row.releaseDate).released ? toggleLove(row) : undefined;
    remember();
    setSave(row.key, { s: 'saving' });
    try {
      const id = await row.mediaId();
      if (!alive.current) return;
      const to = `/${row.type}s/${id}`;
      if (to !== pathname) navigate(to, { state: openedHere() });
      onClose();
    } catch {
      setSave(row.key, { s: 'fail', go: () => void open(row) });
    }
  };

  const actions = (row: Row) => {
    const v = saves[row.key];
    const status = row.key in mine ? mine[row.key] : row.status;
    if (v) {
      return (
        <span role="status" className="flex items-center gap-2 whitespace-nowrap text-meta font-semibold text-white/80">
          {v.s === 'saving' ? <><Spinner label="" /> Saving…</> : v.s === 'saved' ? 'Saved' : <b className="text-coral-soft">Didn’t save</b>}
          {v.go && (
            <button type="button" data-undo={row.key} onClick={v.go} className={SMALL}>
              {v.s === 'saved' ? 'Undo' : 'Try again'}
            </button>
          )}
        </span>
      );
    }
    if (start.love && releaseState(row.releaseDate).released) {
      const on = lovedId(row);
      return (
        <button type="button" aria-pressed={on !== undefined} aria-label={`I love ${row.title}`} disabled={on !== undefined && !canUnlove(on)}
          onClick={() => void toggleLove(row)} className={on === undefined ? SMALL : `${SMALL} border-mint/60 text-mint`}>
          I love it
        </button>
      );
    }
    if (status) return <span className="truncate text-meta font-semibold text-white/65">{statusLabel(status, row.type)}</span>;
    return (
      <>
        {!releaseState(row.releaseDate).released && <span className="text-meta font-semibold text-white/65">Not out yet</span>}
        <button type="button" aria-label={`${statusLabel(STATUS.notStarted, row.type)}: ${row.title}`} onClick={() => void save(row, STATUS.notStarted)} className={SMALL}>
          Want
        </button>
        {/* before it is out it can only be waited for */}
        {releaseState(row.releaseDate).released && (
          <button type="button" aria-label={`${statusLabel(STATUS.finished, row.type)}: ${row.title}`} onClick={() => setFinishing(row)} className={SMALL}>
            {statusLabel(STATUS.finished, row.type)}
          </button>
        )}
      </>
    );
  };

  // ------------------------------------------------------------ keys

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (finishing || openId || e.ctrlKey || e.altKey || e.metaKey) return;
    const from = e.target as HTMLElement;
    const typing = from === input.current;
    if (typing && e.key === 'Enter') {
      if (deep || inAddons || !q) return;
      const first = panel.current?.querySelector<HTMLElement>('[data-hit]');
      // only what answers the text on screen: a quick Enter must not open the last search's top title
      if (main.fresh && main.page?.items.length) first?.click();
      else if (main.fresh || main.failed) goDeep();
      return;
    }
    if (!e.key.startsWith('Arrow') || (typing && e.key !== 'ArrowDown')) return;
    if (!typing && !from.closest('[data-results]')) return;
    e.preventDefault();
    const hits = Array.from(panel.current?.querySelectorAll<HTMLElement>('[data-hit]') ?? []);
    const next = typing ? hits[0] : nearest(from.closest('[data-cell]')?.querySelector<HTMLElement>('[data-hit]') ?? from, hits, e.key);
    if (next) next.focus();
    else if (e.key === 'ArrowUp') input.current?.focus();
  };

  // ------------------------------------------------------------ screen

  const page = main.page;
  const rows: Row[] = useMemo(() => (page?.items ?? []).map(i => ({
    ...i, key: `id:${i.id}`, year: year(i.releaseDate), mediaId: async () => i.id
  })), [page]);
  const twice = useMemo(() => {
    const n: Record<string, number> = {};
    rows.forEach(r => (n[r.title.toLowerCase()] = (n[r.title.toLowerCase()] ?? 0) + 1));
    return n;
  }, [rows]);
  const all = page ? Object.values(page.types).reduce((a, b) => a + b, 0) : 0;

  const yearPicker = (
    <Pick
      name="Year" value={f.year} openId={openId} setOpenId={setOpenId} onPick={v => change({ year: v })}
      options={[
        ['', 'Any'] as [string, string],
        ...YEARS.filter(([k]) => deep || !page || page.years[k] || k === f.year)
      ].map(([value, label]) => ({ value, label, count: deep || !page || !value ? undefined : page.years[value] ?? 0 }))}
    />
  );
  const sortPicker = (
    <Pick
      name="Sort" value={f.sort} any="best" openId={openId} setOpenId={setOpenId} onPick={v => change({ sort: v as Filters['sort'] })}
      options={SORTS.map(([value, label]) => ({ value, label }))}
    />
  );
  const deeper = (
    <button type="button" data-hit onClick={goDeep} className={`${BIG} min-w-80 bg-coral text-ink-inverse hover:bg-coral-hover`}>
      Not here? Search deeper
    </button>
  );

  /** Never on its own: it asks other people's websites, and only when someone wants that. */
  const toAddons = addons.length > 0 && !start.love && (
    <button type="button" data-hit onClick={() => { remember(); setOpenId(null); setInAddons(true); input.current?.focus(); }} className={`${BIG} border border-white/20 hover:border-coral`}>
      Search in add-ons
    </button>
  );

  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label={deep ? 'Search deeper' : 'Search'}
      data-tour={start.love ? 'love' : undefined}
      onKeyDown={onKeyDown}
      // below the title bar, so the window can still be moved and closed
      className="fixed inset-x-0 bottom-0 top-7 z-60 flex flex-col bg-ground px-8 pt-5 motion-safe:animate-[stFade_.18s_ease-out_both] min-[1180px]:px-11 min-[1180px]:pt-8"
    >
      <div className="flex shrink-0 items-center gap-5.5">
        <button type="button" onClick={onClose} className={`${GHOST} flex h-10 items-center gap-3`}>
          ‹ Close <kbd className="rounded-[4px] border border-white/25 px-1.5 font-sans text-micro">Esc</kbd>
        </button>
        <input
          ref={input}
          type="text"
          value={text}
          maxLength={100}
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          onChange={e => setText(e.target.value)}
          aria-label="Search games, movies and books"
          placeholder="Games, movies, books"
          className="h-16 min-w-0 flex-1 border-b-2 border-coral bg-transparent text-display font-bold tracking-[-0.035em] text-ink caret-coral outline-none! placeholder:text-white/28 min-[1180px]:h-22 min-[1180px]:text-hero"
        />
      </div>

      {start.love && (
        <div className="flex shrink-0 items-center gap-5 pb-1 pt-5">
          <b className="text-[18px] tracking-[-0.01em]">Three things you love</b>
          <LovedPlaces items={loved} small />
          <button
            type="button"
            disabled={loved.length < DISCOVER_AT}
            onClick={() => { onClose(); navigate('/discover'); }}
            className={`ml-auto h-10 min-w-33 rounded-control px-4.5 text-[14px] font-bold ${loved.length < DISCOVER_AT ? 'bg-overlay text-ink/70' : 'cursor-pointer bg-coral text-ink-inverse hover:bg-coral-hover'}`}
          >
            {!loved.length ? 'Pick three' : loved.length < DISCOVER_AT ? `${DISCOVER_AT - loved.length} to go` : 'Draw my map'}
          </button>
        </div>
      )}

      <div className="relative z-10 my-4 flex shrink-0 flex-wrap items-center justify-between gap-3">
        {deep || inAddons ? (
          <button type="button" onClick={() => { setDeep(false); setInAddons(false); input.current?.focus(); }} className={`${GHOST} h-10`}>‹ Back to main search</button>
        ) : (
          <div role="group" aria-label="Type" className="flex rounded-card bg-sunk p-1">
            {[null, ...KINDS].map(k => (
              <button
                key={k ?? 'all'}
                type="button"
                aria-pressed={f.type === k}
                onClick={() => change({ type: k })}
                className={`h-8.5 cursor-pointer whitespace-nowrap rounded-control px-3 text-meta font-bold transition-colors ${f.type === k ? 'bg-overlay text-ink' : 'text-white/60 hover:text-ink'}`}
              >
                {k ? MANY[k] : 'All'}
                {page && !idle && <span className="ml-1.5 font-semibold tabular-nums text-white/50">{(k ? page.types[k] ?? 0 : all).toLocaleString('en-US')}</span>}
              </button>
            ))}
          </div>
        )}
        {!inAddons && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {!deep && (
            <Pick
              name="Status" value={f.status} openId={openId} setOpenId={setOpenId} onPick={v => change({ status: v as Filters['status'] })}
              options={STATUS_FILTERS
                .filter(([k]) => !k || !page || statusCount(page.statuses, k) || k === f.status)
                .map(([value, label]) => ({ value, label, count: page && value ? statusCount(page.statuses, value) : undefined }))}
            />
          )}
          {yearPicker}
          {!deep && <ThemePick q={q} f={f} openId={openId} setOpenId={setOpenId} onPick={theme => change({ theme })} />}
          {sortPicker}
          {(deep ? f.year || f.sort !== 'best' : filtered || f.sort !== 'best') && (
            <button
              type="button"
              onClick={() => (deep ? change({ year: '', sort: 'best' }) : setF(NO_FILTERS))}
              className="ml-1 cursor-pointer rounded-control px-1 text-meta font-bold text-white/65 hover:text-ink"
            >
              Clear
            </button>
          )}
        </div>}
      </div>

      {inAddons ? (
        <div data-results className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4 pb-14 pt-1 scrollbar-thin [scrollbar-color:rgba(244,239,234,0.2)_transparent]">
          <InAddons rows={addons} q={q} onLeave={onClose} />
        </div>
      ) : deep ? (
        <Deep q={q} f={f} offline={offline} actions={actions} open={open} />
      ) : (
        <div data-results className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4 pb-14 pt-1 scrollbar-thin [scrollbar-color:rgba(244,239,234,0.2)_transparent]">
          {idle ? (
            recent.length && !start.love ? (
              <div className="flex max-w-full flex-col items-start gap-1">
                <span className="mb-1.5 text-body font-bold text-white/60">Recent</span>
                {recent.map(r => (
                  <button key={r} type="button" data-hit onClick={() => { setText(r); input.current?.focus(); }}
                    className="max-w-full cursor-pointer truncate rounded-control text-section font-bold text-white/50 transition-colors hover:text-ink focus-visible:text-ink">
                    {r}
                  </button>
                ))}
              </div>
            ) : (
              <Say>{start.love ? 'Type something you love. Or pick games, movies or books to browse.' : 'Type a title, a studio, a director or an author. Or pick a filter to browse.'}</Say>
            )
          ) : offline ? (
            <Say>You’re offline. This search runs as soon as you’re back.</Say>
          ) : main.failed ? (
            <Say alert>
              Our database isn’t answering.
              <span className="mt-6 flex gap-3">
                <button type="button" onClick={main.retry} className={`${BIG} bg-coral text-ink-inverse hover:bg-coral-hover`}>Try again</button>
                {q && <button type="button" onClick={goDeep} className={`${BIG} border border-white/20 hover:border-coral`}>Search deeper</button>}
              </span>
            </Say>
          ) : !page ? (
            <div role="status" aria-label="Searching" className="grid grid-cols-[repeat(auto-fill,minmax(134px,1fr))] gap-x-4 gap-y-6 min-[1180px]:grid-cols-[repeat(auto-fill,minmax(168px,1fr))] min-[1180px]:gap-x-5.5 min-[1180px]:gap-y-8">
              {Array.from({ length: 7 }, (_, i) => <div key={i} className="aspect-[3/4] animate-pulse rounded-control bg-white/9" />)}
            </div>
          ) : !rows.length ? (
            <Say>
              {q && !filtered ? <>Our database doesn’t have “{q.slice(0, 60)}”.</> : 'Nothing matches with these filters.'}
              <span className="mt-6 flex gap-3">
                {q && deeper}
                {q && toAddons}
                {filtered && <button type="button" onClick={() => setF(NO_FILTERS)} className={`${BIG} border border-white/20 hover:border-coral`}>Clear filters</button>}
              </span>
            </Say>
          ) : (
            <div className={`transition-opacity ${main.fresh ? '' : 'opacity-60'}`}>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(134px,1fr))] gap-x-4 gap-y-6 min-[1180px]:grid-cols-[repeat(auto-fill,minmax(168px,1fr))] min-[1180px]:gap-x-5.5 min-[1180px]:gap-y-8">
                {rows.map(r => (
                  <div key={r.key} data-cell {...titled({ ...r, mediaId: r.id })} className="min-w-0">
                    <button type="button" data-hit title={r.title} onClick={() => void open(r)} className="block w-full cursor-pointer rounded-control text-left">
                      <Cover src={r.cover} alt={r.title} className="aspect-[3/4] w-full rounded-control outline-1 outline-white/13" />
                      <span className="mt-2.5 block truncate text-body font-bold">{r.title}</span>
                      <span className="block truncate text-meta text-white/60">
                        {ONE[r.type]}, {r.year ?? 'no year'}{twice[r.title.toLowerCase()] > 1 && r.by ? `, ${r.by}` : ''}
                      </span>
                    </button>
                    <div className="mt-2 flex min-h-8 items-center gap-1.5">{actions(r)}</div>
                  </div>
                ))}
              </div>
              {page.total > rows.length && rows.length < 400 && (
                <button type="button" data-hit onClick={main.more} className={`${GHOST} mt-8 w-full`}>
                  Show more of {page.total.toLocaleString('en-US')}
                </button>
              )}
              {q && <div className="mt-10 flex justify-center gap-3 border-t border-white/12 pt-8">{deeper}{toAddons}</div>}
            </div>
          )}
        </div>
      )}

      {finishing && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-scrim/70 p-6" onPointerDown={e => e.target === e.currentTarget && setFinishing(null)}>
          <FinishDialog
            item={finishing}
            onClose={() => setFinishing(null)}
            rating={0}
            onPick={(finish, stars) => {
              setFinishing(null);
              void save(finishing, STATUS.finished, finish, stars);
            }}
          />
        </div>
      )}
    </div>
  );
}

const Say = ({ children, alert }: { children: React.ReactNode; alert?: boolean }) => (
  <div role={alert ? 'alert' : 'status'} className="max-w-170 text-title font-bold">{children}</div>
);

/** The next focusable title in an arrow's direction, by where things sit on screen. */
function nearest(from: HTMLElement, hits: HTMLElement[], key: string) {
  const a = from.getBoundingClientRect();
  const down = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
  const side = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  let best: HTMLElement | undefined;
  let score = Infinity;
  for (const el of hits) {
    const b = el.getBoundingClientRect();
    const dx = b.left - a.left;
    const dy = b.top - a.top;
    if (el === from || (down ? dy * down < 8 : dx * side < 8 || Math.abs(dy) > a.height / 2)) continue;
    // rows first when moving down, then whichever is closest sideways
    const s = down ? Math.abs(dy) * 1000 + Math.abs(dx) : Math.abs(dx);
    if (s < score) [best, score] = [el, s];
  }
  return best;
}

// ---------------------------------------------------------------- our database

function useMain(q: string, f: Filters, on: boolean) {
  const key = JSON.stringify([q, f]);
  const [got, setGot] = useState<{ key: string; page: CatalogPage } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [limit, setLimit] = useState({ key, n: PAGE });
  const [round, setRound] = useState(0);
  const n = limit.key === key ? limit.n : PAGE;

  useEffect(() => {
    if (!on) return;
    let live = true;
    const t = setTimeout(() => {
      const [query, filters] = JSON.parse(key) as [string, Filters];
      searchCatalog(query, filters, n).then(
        page => { if (live) { setGot({ key, page }); setFailed(null); } },
        e => {
          console.error('[RateAnything] search failed', e);
          if (live) setFailed(key);
        }
      );
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [key, n, on, round]);

  return {
    // the last answer stays up while the next one loads, so typing doesn't flash
    page: on ? got?.page ?? null : null,
    fresh: got?.key === key,
    failed: failed === key,
    more: useCallback(() => setLimit({ key, n: Math.min(n + PAGE, 400) }), [key, n]),
    retry: () => { setFailed(null); setGot(null); setRound(r => r + 1); }
  };
}

// ---------------------------------------------------------------- the three services

type Column =
  | { s: 'load' | 'slow' | 'fail' }
  | { s: 'wait'; until: number }
  | { s: 'ok'; hits: SearchHit[] };

/** One service's answer. It asks alone, fails alone, and carries on alone. */
function useSource(type: MediaType, q: string, offline: boolean): [Column, () => void] {
  const [col, setCol] = useState<Column>({ s: 'load' });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!q || offline) return;
    let live = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (fn: () => void, ms: number) => timers.push(setTimeout(() => live && fn(), ms));
    setCol({ s: 'load' });
    // the services count searches by the minute, so wait for a pause in the typing
    later(() => {
      let done = false;
      const end = (c: Column) => {
        if (!live || done) return;
        done = true;
        setCol(c);
      };
      later(() => !done && setCol({ s: 'slow' }), SLOW_MS);
      later(() => end({ s: 'fail' }), GIVE_UP_MS);
      searchMedia(type, q).then(
        hits => end({ s: 'ok', hits }),
        e => {
          const r = (e as { context?: Response }).context;
          if (r?.status !== 429) return end({ s: 'fail' });
          const secs = Math.max(1, retryAfter(r.headers.get('Retry-After')) ?? 20);
          end({ s: 'wait', until: Date.now() + secs * 1000 });
          later(() => setRound(n => n + 1), secs * 1000);
        }
      );
    }, 500);
    return () => { live = false; timers.forEach(clearTimeout); };
  }, [type, q, offline, round]);
  return [col, () => setRound(n => n + 1)];
}

type ListProps = {
  q: string;
  f: Filters;
  offline: boolean;
  actions: (r: Row) => React.ReactNode;
  open: (r: Row) => Promise<void>;
};

const Deep = (p: ListProps) => (
  <div data-results className="-mx-2.5 grid min-h-0 flex-1 grid-cols-3 items-start gap-6 overflow-y-auto px-2.5 pb-14 scrollbar-thin [scrollbar-color:rgba(244,239,234,0.2)_transparent] min-[1180px]:gap-11">
    {KINDS.map(k => <SourceColumn key={k} type={k} {...p} />)}
  </div>
);

function SourceColumn({ type, q, f, offline, actions, open }: ListProps & { type: MediaType }) {
  const [col, retry] = useSource(type, q, offline);
  const [wide, setWide] = useState(false);
  useEffect(() => setWide(false), [q]);
  const [shelf, setShelf] = useState(cachedLibrary);
  useEffect(() => onLibraryChange(() => setShelf(cachedLibrary())), []);

  const rows = useMemo<Row[]>(() => {
    if (col.s !== 'ok') return [];
    const mine = new Map(shelf.filter(i => i.type === type && i.externalId).map(i => [i.externalId!, i.status]));
    return narrow(col.hits, f.year, f.sort).map(h => ({
      key: `${type}:${h.externalId}`, type, externalId: h.externalId, title: h.title, year: h.year, by: h.developers[0] ?? null,
      // a small thumb needs TMDB's small size, not the 780px poster
      cover: h.cover?.replace('/t/p/w780/', '/t/p/w185/') ?? null,
      releaseDate: h.releaseDate, status: mine.get(h.externalId) ?? null,
      mediaId: () => saveCatalogItem(type, h.externalId)
    }));
  }, [col, shelf, f.year, f.sort, type]);

  const name = MANY[type].toLowerCase();
  const loading = q && !offline && (col.s === 'load' || col.s === 'slow');
  return (
    <section aria-label={MANY[type]} aria-busy={!!loading} className="min-w-0">
      <h3 className="mb-2.5 flex items-baseline gap-2 border-b border-white/14 pb-3 text-title font-bold">
        {MANY[type]}
        {q && !offline && rows.length > 0 && <span className="text-white/50 tabular-nums">{rows.length}</span>}
        {loading && col.s === 'slow' && <span role="status" className="ml-auto text-meta font-semibold tracking-normal text-white/60">Still looking…</span>}
      </h3>
      {!q ? (
        <Note title={`Type to search ${name}`} />
      ) : offline ? (
        <Note title="You’re offline">This runs as soon as you’re back.</Note>
      ) : loading ? (
        <div role="status" aria-label={`Searching ${name}`}>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex h-24 animate-pulse items-center gap-3">
              <span className="h-20 w-15 shrink-0 rounded-[5px] bg-white/10" />
              <span className="flex flex-1 flex-col gap-2.5"><span className="h-3.5 w-3/5 rounded bg-white/10" /><span className="h-3 w-2/5 rounded bg-white/10" /></span>
            </div>
          ))}
        </div>
      ) : col.s === 'wait' ? (
        <Note title="Too many searches at once"><Countdown until={col.until} /></Note>
      ) : col.s === 'fail' ? (
        <Note title={`${ONE[type]} search isn’t answering`}>
          The other searches aren’t affected.
          <button type="button" onClick={retry} className={`${GHOST} mt-4 block`}>Try again</button>
        </Note>
      ) : !rows.length ? (
        <Note title={`No ${name} found`}>{f.year ? 'Try another year.' : 'Check the spelling, or try fewer words.'}</Note>
      ) : (
        <>
          {(wide ? rows : rows.slice(0, 6)).map(r => (
            <div key={r.key} data-cell {...titled({ ...r, mediaId: r.id })} className="-mx-2 flex items-center gap-3 rounded-card p-2 focus-within:bg-white/7 hover:bg-white/7">
              <button type="button" data-hit aria-label={`Open ${r.title}`} onClick={() => void open(r)} className="shrink-0 cursor-pointer rounded-[5px]">
                <Cover src={r.cover} alt={r.title} className="h-20 w-15 rounded-[5px]" />
              </button>
              <div className="min-w-0 flex-1">
                <button type="button" tabIndex={-1} title={r.title} onClick={() => void open(r)} className="block w-full cursor-pointer text-left">
                  <span className="block truncate text-body font-bold leading-snug">{r.title}</span>
                  <span className="block truncate text-meta text-white/60">{r.year ?? 'No year'}{r.by ? `, ${r.by}` : ''}</span>
                </button>
                <div className="mt-1.5 flex min-h-8 items-center gap-1.5">{actions(r)}</div>
              </div>
            </div>
          ))}
          {rows.length > 6 && (
            <button type="button" data-hit aria-expanded={wide} onClick={() => setWide(w => !w)} className={`${GHOST} mt-3 h-11 w-full`}>
              {wide ? 'Show fewer' : `Show all ${rows.length}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

const Note = ({ title, children }: { title: string; children?: React.ReactNode }) => (
  <div role="status" className="py-3 text-body text-white/70">
    <b className="block text-lead text-ink">{title}</b>
    {children}
  </div>
);

function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <>Trying again in {Math.max(1, Math.ceil((until - now) / 1000))}s.</>;
}

// ---------------------------------------------------------------- filters

type Opener = { openId: string | null; setOpenId: (id: string | null) => void };
const TRIGGER = 'flex h-10 max-w-48 cursor-pointer items-center gap-2.5 rounded-control border px-3.5 text-meta font-bold whitespace-nowrap transition-colors hover:border-white/50';
const ITEM = 'flex h-8.5 w-full shrink-0 cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-control px-2.5 text-meta font-bold hover:bg-white/8';

/** A filter names itself until it is changed, then shows what it was changed to. */
const trigger = (name: string, label: string | null, open: boolean) => (
  <>
    <span className="truncate">{label ? <><span className="sr-only">{name}: </span>{label}</> : name}</span>
    <ChevronDown size={12} className={`shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
  </>
);

function Pick({ name, value, any = '', options, openId, setOpenId, onPick }: Opener & {
  name: string;
  value: string;
  any?: string;
  options: { value: string; label: string; count?: number }[];
  onPick: (v: string) => void;
}) {
  const open = openId === name;
  const { trigger: btn, menu, onKeyDown } = useMenu(open, () => setOpenId(null));
  const on = value !== any;
  return (
    <div className="relative" onBlur={closeOnFocusOut(() => open && setOpenId(null))}>
      <button ref={btn} type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpenId(open ? null : name)} className={`${TRIGGER} ${on ? 'border-coral' : 'border-white/20'}`}>
        {trigger(name, on ? options.find(o => o.value === value)?.label ?? value : null, open)}
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label={name} onKeyDown={onKeyDown} className={`${MENU} right-0 top-11.5 min-w-50 bg-overlay`}>
          {options.map(o => (
            <button
              key={o.value} type="button" role="menuitemradio" data-current={o.value === value} aria-checked={o.value === value}
              onClick={() => { onPick(o.value); setOpenId(null); }}
              className={`${ITEM} ${o.value === value ? 'bg-white/12' : ''}`}
            >
              <span className="mr-auto">{o.label}</span>
              {o.count !== undefined && <span className="font-semibold tabular-nums text-white/55">{o.count.toLocaleString('en-US')}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** More than eighty themes, so this one has its own search; those with nothing in them are dimmed. */
function ThemePick({ q, f, openId, setOpenId, onPick }: Opener & { q: string; f: Filters; onPick: (v: string) => void }) {
  const open = openId === 'Theme';
  const [find, setFind] = useState('');
  const [got, setGot] = useState<{ key: string; themes: Record<string, number> } | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  // the counts ignore the chosen theme, so picking one doesn't ask again
  const key = JSON.stringify([q, { ...f, theme: '' }]);

  useEffect(() => {
    if (!open) return;
    setFind('');
    field.current?.focus();
    const button = btn.current;
    return () => { if (document.activeElement === document.body) button?.focus(); };
  }, [open]);
  useEffect(() => {
    if (!open || got?.key === key) return;
    let live = true;
    setFailed(false);
    const [query, filters] = JSON.parse(key) as [string, Filters];
    searchCatalog(query, filters, 1, true).then(
      p => live && setGot({ key, themes: p.themes ?? {} }),
      () => live && setFailed(true)
    );
    return () => { live = false; };
  }, [open, key, got?.key]);

  const counts = got?.key === key ? got.themes : null;
  const need = find.trim().toLowerCase();
  const list = Object.keys(got?.themes ?? {})
    .filter(t => t.toLowerCase().includes(need))
    .sort((a, b) => Number(!counts?.[a]) - Number(!counts?.[b]) || a.localeCompare(b));
  const pick = (t: string) => { onPick(t); setOpenId(null); };

  return (
    <div
      ref={box}
      className="relative"
      onBlur={closeOnFocusOut(() => open && setOpenId(null))}
      onKeyDown={e => {
        if (!open || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
        e.preventDefault();
        const all = Array.from(box.current?.querySelectorAll<HTMLElement>('[role=menuitemradio]') ?? []);
        const i = all.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1);
        if (i < 0) field.current?.focus();
        else all[i]?.focus();
      }}
    >
      <button ref={btn} type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpenId(open ? null : 'Theme')} className={`${TRIGGER} ${f.theme ? 'border-coral' : 'border-white/20'}`}>
        {trigger('Theme', f.theme || null, open)}
      </button>
      {open && (
        <div className={`${MENU} right-0 top-11.5 w-77 bg-overlay p-0!`}>
          <input
            ref={field} type="text" value={find} onChange={e => setFind(e.target.value)} placeholder="Find a theme" aria-label="Find a theme" autoComplete="off"
            onKeyDown={e => { if (e.key === 'Enter' && need && list[0]) pick(list[0]); }}
            className="h-11.5 w-full border-b border-white/14 bg-transparent px-4 text-body font-semibold outline-none! placeholder:text-white/55"
          />
          <div role="menu" aria-label="Theme" className="max-h-[min(330px,calc(100vh-300px))] overflow-y-auto p-1.5 scrollbar-thin [scrollbar-color:rgba(244,239,234,0.22)_transparent]">
            {!need && f.theme && <button type="button" role="menuitemradio" aria-checked={false} onClick={() => pick('')} className={ITEM}>Any</button>}
            {!got && !failed && <p className="flex items-center gap-2.5 px-2.5 py-3 text-meta text-white/60"><Spinner label="Loading themes" /> Loading…</p>}
            {failed && !counts && <p className="px-2.5 py-3 text-meta text-white/60">Couldn’t load the themes. Close this and try again.</p>}
            {list.map(t => (
              <button key={t} type="button" role="menuitemradio" aria-checked={t === f.theme} onClick={() => pick(t)}
                className={`${ITEM} ${t === f.theme ? 'bg-white/12' : ''} ${counts && !counts[t] ? 'text-white/45' : ''}`}>
                <span className="mr-auto truncate">{t}</span>
                {t === f.theme && <Check className="text-coral" />}
                {counts && <span className="font-semibold tabular-nums text-white/55">{counts[t].toLocaleString('en-US')}</span>}
              </button>
            ))}
            {got && !list.length && <p className="px-2.5 py-3 text-meta text-white/60">No theme called “{find.trim().slice(0, 30)}”.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
