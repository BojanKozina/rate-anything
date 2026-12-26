import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { markDiscoverSeen } from '@/components/MainTopNav';
import { Seg } from '@/components/Seg';
import { ChevronLeft, ChevronRight } from '@/components/icons';
import { Fuse } from '@/components/Fuse';
import { CORAL, Cover, QUIET, TOAST, UNDO } from '@/components/controls';
import { exportMlDebugReport } from '@/features/dev/mlReport';
import { openAdd } from '@/app/layout/openAdd';
import { DISCOVER_AT } from '@/features/home/homeData';
import { forgetCommunity } from '@/features/home/widgets/data';
import { keyTaken } from '@/components/overlay';
import { fetchLibrary, libraryOwner, onLibraryChange, removeFromLibrary, shelveMedia } from '@/features/library/api';
import type { LibraryItem } from '@/features/library/api';
import { FinishPopup } from '@/features/library/FinishDialog';
import { useNext, wantState } from '@/features/library/NextPart';
import { lovedOf } from '@/features/library/love';
import { useLooseEnds } from '@/features/library/useLooseEnds';
import type { LooseEnd } from '@/features/library/loose';
import { errText, statusLabel } from '@/features/library/labels';
import type { MediaType } from '@/features/library/labels';
import { STATUS, onlyWanted } from '@/features/library/shelf';
import { setUserViewPreview, useAppStatus, useUserViewPreview } from '@/lib/appStatus';
import { supabase } from '@/lib/supabaseClient';
import { LatentMapCanvas } from './LatentMapCanvas';
import { LovedStart } from './LovedPlaces';
import { TasteMap } from './TasteMap';
import { TasteTvContent } from './TasteTvPage';
import { NEXT_ID, RING, fetchAround, fetchOwn, replaceInRing, ring } from './hub';
import type { HubSeed } from './hub';
import { PickOwn } from './PickOwn';
import { selectBalancedSeeds } from './tasteTv';
import {
  MEDIUM_HEX,
  MEDIUM_NAME,
  allowRecommendation,
  dismissRecommendation,
  fetchConstellation,
  fetchSvdMap,
  fetchTasteDna,
  hydrateDiscoverCovers,
  mediaDetailPath,
  refillDiscoverCatalog
} from './api';
import type { ConstellationPick, DiscoverFilter, SvdMapNode } from './api';
import { opensWith, titled } from '@/features/library/menuTag';

const FILTERS = [['all', 'All'], ['game', 'Games'], ['movie', 'Movies'], ['book', 'Books']] as const;
const VIEWS = [['map', 'Map'], ['tv', 'Taste TV']] as const;
const DEV_VIEWS = [['constellation', 'Constellation'], ['map', '2D Taste Map']] as const;
const STARS: Record<number, string> = { 5: 'five stars', 4: 'four stars', 3: 'three stars' };
const EDGE = 'h-10 cursor-pointer rounded-control border border-ink/20 px-[18px] text-[14px] font-bold transition-colors hover:border-ink/50 disabled:opacity-45';

/** The cover travels from the map to the panel. */
function fly(from: Element | null | undefined, to: Element | null) {
  if (!(from instanceof HTMLImageElement) || !to?.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const img = from.cloneNode() as HTMLImageElement;
  img.removeAttribute('class');
  img.style.cssText = `position:fixed;z-index:80;left:${b.x}px;top:${b.y}px;width:${b.width}px;height:${b.height}px;object-fit:cover;border-radius:7px;transform-origin:0 0;pointer-events:none`;
  document.body.append(img);
  to.animate([{ opacity: 0 }, { opacity: 0 }], 640);
  const run = img.animate(
    [{ transform: `translate(${a.x - b.x}px,${a.y - b.y}px) scale(${a.width / b.width},${a.height / b.height})` }, { transform: 'none' }],
    { duration: 640, easing: 'cubic-bezier(.22,.9,.24,1)', fill: 'both' }
  );
  run.onfinish = run.oncancel = () => img.remove();
}

/** A saved answer is back well before this; past it the server is working the matches out again, and the stars come on. */
const STARS_AFTER = 600;

/** The map seen from one title. `pool` is everything close to it, `list` what is in the ring. */
type Hub = { seed: HubSeed; keep: number[]; pool: ConstellationPick[]; list: ConstellationPick[] };

const ALREADY: Record<MediaType, string> = { game: 'Already played it', movie: 'Already seen it', book: 'Already read it' };

/** The next part of a series, as a pick like the others. */
const nextPick = (z: LooseEnd, seed: HubSeed): ConstellationPick => ({
  seedId: seed.id, seedTitle: seed.title, seedType: seed.type, seedCover: seed.cover, seedRating: seed.rating,
  pickId: NEXT_ID, part: z.next, pickTitle: z.next.title, pickType: z.type, pickCover: z.next.cover, pickYear: z.next.releaseDate?.slice(0, 4) ?? '',
  pickRating: null, match: 0, reason: '', sharedThemes: [], themeScore: 0, tasteScore: 0, svdScore: 0, neuralScore: 0, seedThemes: {}, pickThemes: {}
});

type DiscoverNavState = {
  filter?: DiscoverFilter;
  view?: 'constellation' | 'map';
  selectedId?: number | null;
  hub?: Pick<Hub, 'seed' | 'keep'> | null;
  tvDials?: number[];
  tuneSeedTitle?: string;
};

/** What was picked, and the map drawn from it. Kept until the app closes, for this account only. */
let kept: { owner: string; draft: HubSeed[]; own: HubSeed[] | null } = { owner: '', draft: [], own: null };

export default function DiscoverPage() {
  const status = useAppStatus();
  const userView = useUserViewPreview();
  const isDev = Boolean(status?.dev);
  const isDevView = isDev && !userView;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const navState = useLocation().state as DiscoverNavState | null;
  const discoverTab: 'map' | 'tv' = searchParams.get('view') === 'tv' ? 'tv' : 'map';
  const rawSeed = Number(searchParams.get('seed'));
  const seedParam = Number.isInteger(rawSeed) && rawSeed > 0 ? rawSeed : null;
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [tuneNotice, setTuneNotice] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(() => libraryOwner() || null);

  const switchDiscoverTab = useCallback(
    (next: 'map' | 'tv', nextSeedId?: number | null, nextSeedTitle?: string | null) => {
      const params = new URLSearchParams(searchParams);
      params.set('view', next);
      if (next === 'tv' && nextSeedId != null) {
        params.set('seed', String(nextSeedId));
      } else if (next === 'map') {
        params.delete('seed');
      }
      if (nextSeedTitle) {
        setTuneNotice(`Tuned from ${nextSeedTitle}`);
      } else if (next === 'map') {
        setTuneNotice(null);
      }
      setSearchParams(params);
    },
    [searchParams, setSearchParams]
  );

  useEffect(() => {
    if (userId) return;
    supabase.auth.getUser().then(({ data }) => {
      if (data.user?.id) setUserId(data.user.id);
    });
  }, [userId]);

  const [filter, setFilter] = useState<DiscoverFilter>(() => navState?.filter ?? 'all');
  const [view, setView] = useState<'constellation' | 'map'>(() => navState?.view ?? 'constellation');
  /** Your whole map. */
  const [picks, setPicks] = useState<ConstellationPick[]>([]);
  const [hub, setHub] = useState<Hub | null>(null);
  const [mine] = useState(() => (kept.owner === libraryOwner() ? kept : { draft: [], own: null }));
  const [draft, setDraft] = useState<HubSeed[]>(mine.draft);
  /** The titles the map should grow from, or null for the usual one. `drawn` is what `picks` came from. */
  const [own, setOwn] = useState<HubSeed[] | null>(mine.own);
  const [drawn, setDrawn] = useState<HubSeed[] | null>(mine.own);
  const [picking, setPicking] = useState(false);
  const ownRef = useRef(own);
  ownRef.current = own;
  const drawnRef = useRef(drawn);
  drawnRef.current = drawn;
  const pickButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { kept = { owner: libraryOwner(), draft, own }; }, [draft, own]);
  /** The title whose picks are on their way. */
  const [opening, setOpening] = useState<number | null>(() => navState?.hub?.seed.id ?? null);
  const [hubSel, setHubSel] = useState<number | null>(null);
  const hubReq = useRef(0);
  const { ends } = useLooseEnds();

  useEffect(() => {
    if (userId && picks.length) {
      markDiscoverSeen(userId, picks.map(p => p.pickId));
    }
  }, [userId, picks]);
  const [mapNodes, setMapNodes] = useState<SvdMapNode[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(() => navState?.selectedId ?? null);
  const [shelvedIds, setShelvedIds] = useState<ReadonlySet<number>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [loaderKind, setLoaderKind] = useState<'long' | 'quick'>('quick');
  const [holdLoader, setHoldLoader] = useState(false);
  /** The title "Not interested" just took away, while it can still come back. */
  const [gone, setGone] = useState<{ pick: ConstellationPick; before: ConstellationPick[]; hub: Hub | null; filter: DiscoverFilter; own: HubSeed[] | null } | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [exportingReport, setExportingReport] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const panelCover = useRef<HTMLSpanElement>(null);
  const loadReqRef = useRef(0);
  const holdTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    const read = () => void fetchLibrary(userId).then(got => alive && setItems(got)).catch(() => {});
    read();
    const off = onLibraryChange(read);
    return () => {
      alive = false;
      off();
    };
  }, [userId]);
  const locked = !!items && lovedOf(items).length < DISCOVER_AT && seedParam === null;
  const ratingCount = useMemo(() => items && (items.filter(i => i.rating > 0).length || items.length), [items]);
  const seedKinds = useMemo(() => {
    const seeds = items ? selectBalancedSeeds(items, 6) : [];
    return seeds.length ? seeds.map(x => x.kind) : undefined;
  }, [items]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    };
  }, []);

  const load = useCallback(async (activeFilter: DiscoverFilter, kind: 'long' | 'quick' = 'quick') => {
    const reqId = ++loadReqRef.current;
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    const seeds = ownRef.current;
    let shownAt = performance.now();
    setLoaderKind(kind);
    setHoldLoader(false);
    setLoading(true);
    setError(null);
    setMapError(null);
    const stars = window.setTimeout(() => {
      if (kind === 'long' || reqId !== loadReqRef.current) return;
      kind = 'long';
      shownAt = performance.now();
      setLoaderKind('long');
    }, STARS_AFTER);
    try {
      const got = seeds ? await fetchOwn(seeds, activeFilter, libraryOwner()) : await fetchConstellation(activeFilter);
      // grouped by the title they came from, so taking one away leaves the others where they are
      const rows = [...new Set(got.map(r => r.seedId))].flatMap(id => got.filter(r => r.seedId === id));
      if (reqId !== loadReqRef.current) return;
      setPicks(rows);
      setDrawn(seeds);
      const none = activeFilter === 'all' && rows.length ? (seeds ?? []).filter(s => !rows.some(r => r.seedId === s.id)) : [];
      if (none.length) setError(`Nothing close to ${none.map(s => s.title).join(' or ')} yet.`);
      setSelectedId(prev =>
        prev && rows.some(r => r.pickId === prev) ? prev : (rows[0]?.pickId ?? null)
      );

      // Lazily fill any unhydrated TMDB posters once and patch into state cleanly.
      const missingIds = [
        ...rows.filter(r => !r.pickCover).map(r => r.pickId),
        ...rows.filter(r => !r.seedCover).map(r => r.seedId)
      ];
      if (missingIds.length) {
        void hydrateDiscoverCovers(missingIds).then(hydrated => {
          if (reqId !== loadReqRef.current || !Object.keys(hydrated).length) return;
          setPicks(curr =>
            curr.map(r => ({
              ...r,
              pickCover: r.pickCover ?? hydrated[r.pickId]?.cover ?? null,
              seedCover: r.seedCover ?? hydrated[r.seedId]?.cover ?? null
            }))
          );
        });
      }
    } catch (e) {
      if (reqId === loadReqRef.current) {
        setError(errText(e, 'Could not load recommendations right now.'));
        // the map still there belongs to other titles than the button says
        if (drawnRef.current !== seeds) {
          setPicks([]);
          setDrawn(seeds);
        }
      }
    } finally {
      window.clearTimeout(stars);
      if (reqId === loadReqRef.current) {
        const elapsed = performance.now() - shownAt;
        const minMs = kind === 'long' ? 1000 : 400;
        // stars that only just came on stay long enough to be seen
        if ((kind === 'long' || elapsed >= 60) && elapsed < minMs) {
          setHoldLoader(true);
          holdTimerRef.current = window.setTimeout(() => {
            if (reqId !== loadReqRef.current) return;
            setHoldLoader(false);
          }, Math.round(minMs - elapsed));
        }
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    // nothing to work from yet; the third pick on that page brings us back here
    if (locked) return;
    void load(filter);
  }, [filter, load, locked, own]);

  useEffect(() => {
    if (!isDevView || !picks.length) {
      setMapNodes([]);
      return;
    }
    let alive = true;
    setMapError(null);
    void fetchSvdMap(picks.map(r => r.pickId))
      .then(svdRows => {
        if (!alive) return;
        const seedByPick = new Map(picks.map(r => [r.pickId, { seedId: r.seedId, match: r.match }]));
        setMapNodes(
          svdRows.map(n =>
            n.role === 'pick'
              ? {
                  ...n,
                  seedId: seedByPick.get(n.nodeId)?.seedId ?? null,
                  matchScore: seedByPick.get(n.nodeId)?.match ?? null
                }
              : n
          )
        );
      })
      .catch(mapErr => {
        if (alive) setMapError(errText(mapErr, 'Could not load 2D Taste Map vectors.'));
      });
    return () => {
      alive = false;
    };
  }, [isDevView, picks]);

  const activeView = isDevView ? view : 'constellation';

  /** One chosen title stands in the middle, with no bigger map behind it. */
  const centre = hub?.seed ?? (drawn?.length === 1 ? drawn[0] : null);
  /** The open series the title in the middle belongs to, unless another type is being looked at. */
  const end = useMemo(
    () => (centre && ends?.find(z => z.type === centre.type && (filter === 'all' || filter === z.type) && z.parts.some(p => p.mediaId === centre.id))) || null,
    [centre, ends, filter]
  );
  /** What is on the map right now. */
  const shown = useMemo(() => {
    const list = hub ? hub.list : picks;
    if (!end || !centre) return list;
    const own = new Set(end.parts.map(p => p.mediaId));
    return [nextPick(end, centre), ...list.filter(p => !own.has(p.pickId))].slice(0, RING);
  }, [hub, centre, end, picks]);
  const wanted = hub ? hubSel : selectedId;
  const selectedIndex = useMemo(() => shown.findIndex(p => p.pickId === wanted), [shown, wanted]);
  const selected = selectedIndex >= 0 ? shown[selectedIndex] : shown[0] ?? null;
  /** The series the selected pick carries on, if it is that pick. */
  const nextUp = selected?.pickId === NEXT_ID ? end : null;

  const goHub = useCallback(async (seed: HubSeed, keep: number[], sel: number | null = null) => {
    const req = ++hubReq.current;
    setOpening(seed.id);
    setError(null);
    try {
      const pool = await fetchAround(seed, libraryOwner());
      if (req !== hubReq.current) return;
      if (!pool.length) return setError(`Nothing close to ${seed.title} yet.`);
      setHubSel(sel);
      setHub({ seed, keep, pool, list: ring(pool, filterRef.current, keep) });
    } catch (e) {
      if (req === hubReq.current) setError(errText(e, `Could not load the picks for ${seed.title}.`));
    } finally {
      if (req === hubReq.current) setOpening(null);
    }
  }, []);
  const openHub = (id: number) => {
    const mine = picks.filter(p => p.seedId === id);
    const [p] = mine;
    if (!p || waiting) return;
    setPicking(false);
    void goHub({ id, title: p.seedTitle, type: p.seedType, cover: p.seedCover, rating: p.seedRating }, mine.map(m => m.pickId));
  };
  const leaveHub = useCallback(() => {
    hubReq.current++;
    setOpening(null);
    if (!hub) return;
    // the same pick stays selected if the big map has it, else that title's first
    setSelectedId((picks.find(p => p.pickId === hubSel) ?? picks.find(p => p.seedId === hub.seed.id))?.pickId ?? null);
    setHub(null);
    const id = hub.seed.id;
    if (document.activeElement === document.body || document.activeElement?.closest('[data-hub-back],[data-node]'))
      requestAnimationFrame(() => mainRef.current?.querySelector<HTMLElement>(`[data-key="s${id}"]`)?.focus({ preventScroll: true }));
  }, [hub, hubSel, picks]);

  const draw = (seeds: HubSeed[] | null) => {
    hubReq.current++;
    setOpening(null);
    setHub(null);
    setPicking(false);
    if (seeds) setFilter('all');
    setOwn(seeds);
    // the button that was pressed goes away with its panel
    requestAnimationFrame(() => pickButton.current?.focus({ preventScroll: true }));
  };
  const closePicking = useCallback(() => {
    setPicking(false);
    pickButton.current?.focus({ preventScroll: true });
  }, []);

  const filterRef = useRef(filter);
  filterRef.current = filter;
  const changeFilter = (f: DiscoverFilter) => {
    setFilter(f);
    setHub(h => h && { ...h, list: ring(h.pool, f, h.keep) });
  };

  // back from a title's page: the same one is still in the middle
  const cameWith = useRef(navState?.hub ?? null);
  useEffect(() => {
    const was = cameWith.current;
    cameWith.current = null;
    if (was) void goHub(was.seed, was.keep, navState?.selectedId ?? null);
  // only what the page was opened with
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goHub]);

  const themeCompare = useMemo(() => {
    if (!selected) return [];
    const keys = new Set([
      ...selected.sharedThemes,
      ...Object.keys(selected.seedThemes),
      ...Object.keys(selected.pickThemes)
    ]);
    return [...keys]
      .map(name => ({
        name,
        seed: selected.seedThemes[name] ?? 0,
        pick: selected.pickThemes[name] ?? 0
      }))
      .sort((a, b) => Math.min(b.seed, b.pick) + (b.seed + b.pick) * 0.25 - (Math.min(a.seed, a.pick) + (a.seed + a.pick) * 0.25))
      .slice(0, 4);
  }, [selected]);

  const mediaLinkState = useMemo(
    () => ({ discover: true, discoverState: { filter, view: activeView, selectedId: wanted, ...(hub && { hub: { seed: hub.seed, keep: hub.keep } }) } }),
    [filter, activeView, wanted, hub]
  );

  const next = useNext(mediaLinkState);
  const openMedia = (kind: MediaType, id: number) => {
    // the next part has no page id of its own here, and may still have to be saved
    if (id !== NEXT_ID) navigate(mediaDetailPath(kind, id), { state: mediaLinkState });
    else if (end) void next.open(end);
  };
  const [finishing, setFinishing] = useState(false);

  /** Lights the way to a title and carries its cover over to the panel. */
  const choose = useCallback((id: number) => {
    fly(mainRef.current?.querySelector(`[data-node="${id}"] img`), panelCover.current);
    (hub ? setHubSel : setSelectedId)(id);
    setPicking(false);
  }, [hub]);

  /** The panel is a new one for every title: the button that was pressed has its twin there. */
  const refocus = (part: string) =>
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) document.querySelector<HTMLElement>(`[data-part="${part}"]`)?.focus({ preventScroll: true });
    });

  const stepPick = useCallback(
    (delta: -1 | 1) => {
      if (!shown.length) return;
      const idx = selectedIndex < 0 ? 0 : selectedIndex;
      const next = (idx + delta + shown.length) % shown.length;
      choose(shown[next].pickId);
    },
    [shown, selectedIndex, choose]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || discoverTab !== 'map' || picking || keyTaken(e)) return;
      if (e.key === 'ArrowLeft') stepPick(-1);
      else if (e.key === 'ArrowRight') stepPick(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepPick, discoverTab, picking]);

  // before anything else hears it, so an open menu or dialog is still there to be seen, and goes first
  useEffect(() => {
    if (!hub || picking || discoverTab !== 'map') return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"],[role="menu"]')) leaveHub();
    };
    window.addEventListener('keydown', onEsc, true);
    return () => window.removeEventListener('keydown', onEsc, true);
  }, [hub, picking, discoverTab, leaveHub]);

  /** It may have been started or rated since, from its menu or its page: that is no longer this button's to take off. */
  const held = items?.find(i => i.mediaId === selected?.pickId);
  const theirs = !!held && !onlyWanted(held);
  const listed = !!held || (!!selected && shelvedIds.has(selected.pickId));

  const handleAddToShelf = async () => {
    if (!userId || !selected || busyAction || theirs) return;
    const { pickId } = selected;
    const on = listed;
    setBusyAction(true);
    setError(null);
    try {
      await (on ? removeFromLibrary(userId, pickId) : shelveMedia(userId, pickId, STATUS.notStarted));
      forgetCommunity();
      setShelvedIds(prev => {
        const next = new Set(prev);
        if (on) next.delete(pickId);
        else next.add(pickId);
        return next;
      });
    } catch (e) {
      setError(errText(e, on ? 'Could not take that title off your list.' : 'Could not add that title to your shelf.'));
    } finally {
      setBusyAction(false);
    }
  };

  useEffect(() => {
    if (!gone) return;
    const t = window.setTimeout(() => setGone(null), 6000);
    return () => window.clearTimeout(t);
  }, [gone]);

  const handleDismiss = async () => {
    if (!selected || busyAction) return;
    const pick = selected;
    if (hub) {
      setBusyAction(true);
      setError(null);
      try {
        await dismissRecommendation(pick.pickId, pick.seedId);
        const list = replaceInRing(hub.list, hub.pool, filter, pick.pickId);
        const at = hub.list.findIndex(p => p.pickId === pick.pickId);
        // the map may have moved on to another title, or another type, while this was saving
        setHub(h => (h?.seed.id === hub.seed.id
          ? { ...h, list: filterRef.current === filter ? list : h.list.filter(p => p.pickId !== pick.pickId), pool: h.pool.filter(p => p.pickId !== pick.pickId) }
          : h));
        setHubSel(s => (s === pick.pickId || s === null ? (list[at] ?? list[0])?.pickId ?? null : s));
        // it may be on the big map as well
        setPicks(all => all.filter(p => p.pickId !== pick.pickId));
        setGone({ pick, before: picks, hub, filter, own: drawn });
      } catch (e) {
        setError(errText(e, 'Could not dismiss that recommendation.'));
      } finally {
        setBusyAction(false);
      }
      return;
    }
    const before = picks;
    const rest = picks.filter(p => p.pickId !== pick.pickId);
    const req = loadReqRef.current;
    setBusyAction(true);
    setError(null);
    try {
      await dismissRecommendation(pick.pickId, pick.seedId);
      setPicks(all => all.filter(p => p.pickId !== pick.pickId));
      setSelectedId((rest.find(p => p.seedId === pick.seedId) ?? rest[Math.min(selectedIndex, rest.length - 1)])?.pickId ?? null);
      setGone({ pick, before, hub: null, filter, own: drawn });
    } catch (e) {
      setError(errText(e, 'Could not dismiss that recommendation.'));
      return;
    } finally {
      setBusyAction(false);
    }
    if (!rest.length) return void load(filter);
    // the next closest title takes the empty place, without moving the ones already there
    const fresh = await (drawn ? fetchOwn(drawn, filter, libraryOwner()) : fetchConstellation(filter, 6, 2, true)).catch(() => []);
    if (req !== loadReqRef.current) return;
    const next = (curr: ConstellationPick[]) =>
      fresh.find(f => f.seedId === pick.seedId && f.pickId !== pick.pickId && !curr.some(p => p.pickId === f.pickId));
    setPicks(curr => {
      // undone while we were asking
      if (curr.some(p => p.pickId === pick.pickId)) return curr;
      const found = next(curr);
      if (!found) return curr;
      const i = before.findIndex(p => p.pickId === pick.pickId);
      return [...curr.slice(0, i), found, ...curr.slice(i)];
    });
  };

  const undoDismiss = async () => {
    if (!gone) return;
    const { pick, before, hub: was, filter: then, own: from } = gone;
    setGone(null);
    try {
      await allowRecommendation(pick.pickId);
      // another type, or another map, is there by now: what was there before does not belong on it
      if (filterRef.current === then && ownRef.current === from) setPicks(before);
      else if (!was) return void load(filterRef.current);
      if (!was) return setSelectedId(pick.pickId);
      // still looking at the same title: put it back in its place
      setHub(h => (h?.seed.id === was.seed.id ? { ...was, list: filterRef.current === then ? was.list : ring(was.pool, filterRef.current, was.keep) } : h));
      setHubSel(pick.pickId);
    } catch (e) {
      setError(errText(e, 'Could not bring that title back.'));
    }
  };

  const handlePullFresh = async () => {
    if (pulling) return;
    const targetKind = filter === 'all' ? 'movie' : filter;
    setLoaderKind('long');
    setPulling(true);
    setError(null);
    try {
      const [top] = await fetchTasteDna(5);
      await refillDiscoverCatalog(targetKind, top?.theme ?? 'Science Fiction');
      await load(filter, 'long');
    } catch (e) {
      setError(errText(e, 'Could not look for more titles.'));
    } finally {
      setPulling(false);
    }
  };

  const handleExportReport = async () => {
    if (exportingReport) return;
    setExportingReport(true);
    setExportNotice(null);
    try {
      const msg = await exportMlDebugReport('copy');
      setExportNotice(msg);
      setTimeout(() => setExportNotice(null), 2500);
    } catch (e) {
      setError(errText(e, 'Could not export ML report.'));
    } finally {
      setExportingReport(false);
    }
  };

  const waiting: 'long' | 'quick' | null = hub ? null : pulling ? 'long' : loading || holdLoader ? loaderKind : null;

  if (locked && userId)
    return (
      <div className="h-full overflow-y-auto bg-ground">
        <LovedStart items={lovedOf(items)} onOpen={() => openAdd(null, '', true)} />
      </div>
    );

  return (
    <div {...opensWith(mediaLinkState)} className="flex h-full min-h-0 flex-col bg-ground">
      <h1 className="sr-only">Discover</h1>
      <header className="relative z-10 flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 px-8 py-3.5 max-[1180px]:px-5 max-[1180px]:py-3">
        <Seg label="Discover view" value={discoverTab} options={VIEWS} onPick={v => switchDiscoverTab(v)} />
        {discoverTab === 'map' && activeView === 'constellation' && (
          <div className="flex shrink-0 items-center gap-2">
            <button
              ref={pickButton}
              type="button"
              aria-expanded={picking}
              onClick={() => {
                if (!picking && own) setDraft(own);
                setPicking(!picking);
              }}
              className={`flex h-10.5 cursor-pointer items-center gap-2.5 rounded-card border px-4 text-[14px] font-bold whitespace-nowrap transition-colors ${picking || own ? 'border-transparent bg-ink/10' : 'border-ink/20 hover:border-ink/50'}`}
            >
              {own && <span aria-hidden className="flex gap-[3px]">{own.slice(0, 3).map(s => <Cover key={s.id} src={s.cover} alt="" className="h-[27px] w-5 rounded-[3px]" />)}</span>}
              {own ? 'Your picks' : 'Pick your own'}
            </button>
            {own && (
              <button type="button" onClick={() => draw(null)} className="h-10.5 cursor-pointer px-2 text-[14px] font-bold whitespace-nowrap text-ink/74 hover:text-ink">Your usual map</button>
            )}
          </div>
        )}
        <div className="ml-auto flex min-w-0 items-center gap-3">
          {discoverTab === 'map' && isDevView && (
            <>
              <Seg label="Map type" value={view} options={DEV_VIEWS} onPick={setView} />
              <button
                type="button"
                disabled={exportingReport}
                onClick={() => void handleExportReport()}
                className={`${QUIET} !h-8 px-3 text-micro`}
              >
                {exportingReport ? 'Exporting…' : exportNotice ?? 'Copy ML report'}
              </button>
              <button type="button" disabled={pulling} onClick={() => void handlePullFresh()} className={`${QUIET} !h-8 px-3 text-micro`}>
                Fetch titles
              </button>
            </>
          )}
          {isDev && (
            <button type="button" onClick={() => setUserViewPreview(!userView)} className={`${QUIET} !h-8 px-3 text-micro`}>
              {userView ? 'Dev view' : 'Preview as user'}
            </button>
          )}
          {discoverTab === 'map' && <Seg label="Show" value={filter} options={FILTERS} onPick={changeFilter} />}
        </div>
      </header>

      {discoverTab === 'tv' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <TasteTvContent
            embedded
            initialSeedId={seedParam}
            initialDials={navState?.tvDials ?? null}
            initialToast={tuneNotice ?? (navState?.tuneSeedTitle ? `Tuned from ${navState.tuneSeedTitle}` : null)}
          />
        </div>
      ) : (
        <div data-tour="map" className="flex min-h-0 flex-1">
          <div ref={mainRef} aria-busy={waiting ? true : undefined} className="relative flex min-w-0 flex-1 flex-col">
            {hub && activeView === 'constellation' && (
              <button type="button" data-hub-back onClick={leaveHub} className={`${EDGE} absolute left-8 top-2.5 z-4 bg-ground`}>‹ {drawn ? 'All your picks' : 'Your whole map'}</button>
            )}
            {error && (
              <p role="alert" className="absolute left-8 top-2 z-10 rounded-control bg-raised px-4 py-2.5 text-[14px] text-coral-soft">
                {error}{' '}
                {!picks.length && !waiting && (
                  <button type="button" onClick={() => void load(filter)} className="cursor-pointer font-bold text-ink underline underline-offset-4">
                    Try again
                  </button>
                )}
              </p>
            )}
            {!waiting && !shown.length && !hub ? (
              <div className="flex max-w-130 flex-1 flex-col items-start justify-center gap-3 px-16">
                <b className="text-[32px] leading-[1.05] tracking-[-0.025em]">No matches here yet</b>
                {drawn ? <>
                  <p className="text-[16px] leading-normal text-ink/62">Nothing we know of is close enough to what you picked.</p>
                  <button type="button" onClick={() => { setDraft(drawn); setPicking(true); }} className={`${EDGE} mt-2`}>Change your picks</button>
                </> : <>
                <p className="text-[16px] leading-normal text-ink/62">
                  Rate a few more titles three stars or higher, or make them favourites, and their themes will lead somewhere.
                </p>
                <button type="button" onClick={() => void handlePullFresh()} className={`${EDGE} mt-2`}>Look for more titles</button>
                </>}
              </div>
            ) : activeView === 'map' && !waiting ? (
              mapNodes.length > 0 ? (
                <LatentMapCanvas
                  nodes={mapNodes}
                  selectedPickId={selected?.pickId ?? null}
                  onSelectPick={id => setSelectedId(id)}
                  onOpenItem={openMedia}
                />
              ) : (
                <p className="m-auto max-w-md p-10 text-center text-meta text-ink/62">
                  {mapError ?? 'No latent vectors were returned for your logged titles and picks yet.'}
                </p>
              )
            ) : (
              <TasteMap
                picks={shown}
                hub={centre}
                own={!!drawn}
                fromPicks={!!own}
                busy={opening !== null}
                onHub={openHub}
                selectedId={selected?.pickId ?? null}
                loading={waiting}
                ratingCount={ratingCount}
                seedKinds={seedKinds}
                onSelect={choose}
                onOpen={openMedia}
              />
            )}
          </div>

          {picking && activeView === 'constellation' ? (
            <PickOwn items={items ?? []} picks={draft} onChange={setDraft} onDraw={() => draw(draft)} onClose={closePicking} />
          ) : <aside
            aria-label="Picked title"
            className="relative flex w-96 shrink-0 flex-col gap-[18px] overflow-y-auto border-l border-ink/8 px-8 pt-5 [scrollbar-width:none]! max-[1180px]:w-[290px] max-[1180px]:px-5 max-[1180px]:pt-4 [@media(max-height:700px)]:gap-3"
          >
            <p role="status" className="sr-only">{!waiting && selected?.pickTitle}</p>
            {waiting ? (
              <div aria-hidden className="tmap-panel">{Array.from({ length: 8 }, (_, i) => <i key={i} />)}</div>
            ) : selected && (
              <Panel
                key={selected.pickId}
                pick={selected}
                themes={themeCompare}
                coverRef={panelCover}
                series={nextUp}
                onStep={shown.length > 1 ? by => { stepPick(by); refocus(`step${by}`); } : undefined}
                onOpen={() => openMedia(selected.pickType, selected.pickId)}
                onOpenSeed={() => openMedia(selected.seedType, selected.seedId)}
                dev={isDevView}
                picked={!!drawn?.some(s => s.id === selected.seedId)}
              >
                <button
                  type="button"
                  disabled={busyAction || next.busy !== null || (!nextUp && theirs)}
                  onClick={() => void (nextUp ? next.want(nextUp) : handleAddToShelf())}
                  className={(nextUp ? wantState(nextUp).on : listed) ? `${EDGE} border-ink bg-ink/10` : `${CORAL} h-10 text-[14px]`}
                >
                  {nextUp
                    ? `${wantState(nextUp).on ? '✓ ' : ''}${wantState(nextUp).label}`
                    : listed
                    ? `✓ ${held && held.status !== STATUS.notStarted ? statusLabel(held.status, selected.pickType) : 'On your list'}`
                    : statusLabel(STATUS.notStarted, selected.pickType)}
                </button>
                <div className="flex gap-2.5">
                  <button type="button" onClick={() => openMedia(selected.pickType, selected.pickId)} className={`${EDGE} flex-1`}>Details</button>
                  <button type="button" onClick={() => (nextUp ? void next.run(nextUp, 'Could not open that in Taste TV.', async () => switchDiscoverTab('tv', await next.idOf(nextUp), nextUp.next.title)) : switchDiscoverTab('tv', selected.pickId, selected.pickTitle))} className={`${EDGE} flex-1 whitespace-nowrap px-1!`}>
                    Tune Taste TV
                  </button>
                </div>
                <button
                  type="button"
                  disabled={busyAction || next.busy !== null}
                  data-part="no"
                  onClick={() => (nextUp ? setFinishing(true) : void handleDismiss().then(() => refocus('no')))}
                  className="h-[34px] cursor-pointer text-[14px] font-bold text-ink/72 hover:text-ink"
                >
                  {nextUp ? ALREADY[nextUp.type] : 'Not interested'}
                </button>
              </Panel>
            )}
          </aside>}
        </div>
      )}
      {finishing && nextUp && (
        <FinishPopup
          item={{ title: nextUp.next.title, type: nextUp.type, releaseDate: nextUp.next.releaseDate, cover: nextUp.next.cover }}
          onClose={() => setFinishing(false)}
          rating={0}
          onPick={(f, stars) => {
            setFinishing(false);
            void next.finish(nextUp, f, stars);
          }}
        />
      )}
      {next.toast}
      {gone && (
        <div role="status" className={TOAST}>
          We won’t suggest {gone.pick.pickTitle} again
          <button type="button" onClick={() => void undoDismiss()} className={UNDO}>Undo</button>
          <Fuse ms={6000} of={gone} />
        </div>
      )}
    </div>
  );
}

/** "the Red Rising Saga", but "Dishonored". */
const partOf = (name: string) => (/^the /i.test(name) || !/saga|trilogy/i.test(name) ? name : `the ${name}`);

function Panel({ pick, series, themes, coverRef, onStep, onOpen, onOpenSeed, dev, picked, children }: {
  pick: ConstellationPick;
  /** It is there because of a title chosen with Pick your own. */
  picked: boolean;
  /** Set when the pick is the next part of this series. */
  series: LooseEnd | null;
  themes: { name: string; seed: number; pick: number }[];
  coverRef: React.Ref<HTMLSpanElement>;
  onStep?: (by: -1 | 1) => void;
  onOpen: () => void;
  onOpenSeed: () => void;
  /** Also show how the match was scored. */
  dev: boolean;
  children: React.ReactNode;
}) {
  const colour = MEDIUM_HEX[pick.pickType];
  const mark = titled({ mediaId: pick.pickId, ...pick.part, type: pick.pickType, title: pick.pickTitle, cover: pick.pickCover, year: pick.pickYear });
  const shared = pick.sharedThemes.slice(0, 2).map(t => t.toLowerCase()).join(' and ');
  const step = 'flex h-8 w-9 cursor-pointer items-center justify-center rounded-control border border-ink/20 transition-colors hover:border-ink/50';
  // each part follows the cover in
  const part = (i: number) => ({ className: 'tmap-part', style: { animationDelay: `${90 + i * 45}ms` } });
  return (
    <>
      <div {...part(0)}>
        <div className="flex min-h-8 items-center justify-between">
          <span className="flex items-center gap-2 text-[14px] font-bold">
            <i className="h-2 w-2 rounded-[2px]" style={{ background: colour }} />
            {MEDIUM_NAME[pick.pickType]}{pick.pickYear && `, ${pick.pickYear}`}
          </span>
          {onStep && (
            <span className="flex gap-2">
              <button type="button" aria-label="Previous match" data-part="step-1" onClick={() => onStep(-1)} className={step}><ChevronLeft size={12} /></button>
              <button type="button" aria-label="Next match" data-part="step1" onClick={() => onStep(1)} className={step}><ChevronRight size={12} /></button>
            </span>
          )}
        </div>
      </div>
      {/* in a low window the name stands beside its cover, which leaves room for the themes */}
      <div className="contents [@media(max-height:700px)]:flex [@media(max-height:700px)]:items-start [@media(max-height:700px)]:gap-3.5">
      <span ref={coverRef} {...mark} className="w-46 shrink-0 [@media(max-height:700px)]:w-18">
        <button type="button" aria-label={`Open ${pick.pickTitle}`} onClick={onOpen} className="block w-full cursor-pointer">
          <Cover src={pick.pickCover} alt={pick.pickTitle} className="aspect-3/4 w-full rounded-control ring-1 ring-ink/13" />
        </button>
      </span>
      <div {...part(1)}>
        <h2 {...mark} title={pick.pickTitle} className="line-clamp-4 pb-[.1em] text-[32px] font-bold leading-[1.05] tracking-[-0.025em] [overflow-wrap:anywhere] max-[1180px]:text-[22px]">{pick.pickTitle}</h2>
      </div>
      </div>
      <div {...part(2)}>
        <p className="text-[16px] leading-normal text-ink/62">
          {series ? <>You finished <b className="text-ink">{series.last.title}</b>, so this comes next. {MEDIUM_NAME[series.type]} {series.next.position} in {partOf(series.name)}.</> : <>
          {picked ? 'You picked ' : pick.seedRating > 0 ? 'You gave ' : 'You have '}
          <button {...titled({ mediaId: pick.seedId, type: pick.seedType, title: pick.seedTitle, cover: pick.seedCover })} type="button" onClick={onOpenSeed} className="cursor-pointer text-left font-bold text-ink hover:text-coral">{pick.seedTitle}</button>
          {picked ? '.' : pick.seedRating > 0 ? ` ${STARS[pick.seedRating] ?? `${pick.seedRating} stars`}.` : ' on your shelves.'}
          {shared ? ` They share ${shared}.` : ` ${pick.reason}`}</>}
        </p>
      </div>
      {themes.length > 0 && (
        <div {...part(3)}>
          <div className="flex flex-col gap-2">
            <p aria-hidden className="flex gap-4 text-[13px] text-ink/62">
              {[['rgba(244,239,234,.6)', pick.seedTitle], [colour, pick.pickTitle]].map(([c, name]) => (
                <span key={c} className="flex min-w-0 items-center gap-1.5"><i className="h-[5px] w-3.5 shrink-0 rounded" style={{ background: c }} /><span className="truncate">{name}</span></span>
              ))}
            </p>
            {themes.map(t => (
              <div key={t.name} className="grid grid-cols-[minmax(0,1fr)_55%] items-center gap-x-3 text-[14px] font-bold">
                <span title={t.name} className="row-span-2 truncate">{t.name}</span>
                {([[t.seed, 'rgba(244,239,234,.6)', pick.seedTitle], [t.pick, colour, pick.pickTitle]] as const).map(([v, c, whose]) => (
                  <span
                    key={c}
                    role="img"
                    aria-label={`${whose}: ${Math.round(v * 100)}%`}
                    className="my-px block h-[5px] overflow-hidden rounded bg-ink/9"
                  >
                    <span className="block h-full" style={{ width: `${Math.min(100, v * 100)}%`, background: c }} />
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
      {/* a title in the middle scores its own picks, without these four parts */}
      {dev && !series && pick.neuralScore + pick.themeScore + pick.svdScore + pick.tasteScore > 0 && (
        <dl className="grid grid-cols-[1fr_auto] gap-1 text-micro text-ink/62">
          <dt className="font-bold text-ink">ML breakdown</dt><dd>{pick.match}% match</dd>
          {([['Neural plot', pick.neuralScore], ['Theme cosine', pick.themeScore], ['Joint LSA', pick.svdScore], ['Taste DNA', pick.tasteScore]] as const).map(([l, v]) => (
            <div key={l} className="contents"><dt>{l}</dt><dd className="text-right tabular-nums">{Math.round(v * 100)}%</dd></div>
          ))}
        </dl>
      )}
      <div className="sticky bottom-0 mt-auto flex flex-col gap-2.5 bg-ground pb-6 pt-3 [@media(max-height:700px)]:gap-2 [@media(max-height:700px)]:pb-2">{children}</div>
    </>
  );
}
