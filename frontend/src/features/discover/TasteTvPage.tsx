import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { HiddenRail } from '@/components/HiddenRail';
import { useMenu } from '@/components/overlay';
import {
  STATUS,
  fetchLibrary,
  libraryOwner,
  onLibraryChange,
  removeFromLibrary,
  shelveMedia
} from '@/features/library/api';
import { onlyWanted } from '@/features/library/shelf';
import type { Status } from '@/features/library/shelf';
import { setUserViewPreview, useAppStatus, useUserViewPreview } from '@/lib/appStatus';
import { supabase } from '@/lib/supabaseClient';
import { errText, statusLabel } from '@/features/library/labels';
import {
  MEDIUM_HEX,
  fetchTasteTvPool,
  hydrateDiscoverCovers,
  mediaDetailPath,
  searchTasteTvSeeds
} from './api';
import {
  BAND_DEG,
  SEED_KIND_LABEL,
  TV_BANDS,
  Y_MAX,
  Y_MIN,
  clampKnob,
  defaultSlots,
  explainTasteTvMatch,
  flatCoverBg,
  formatYearReadout,
  knobAngle,
  knobWord,
  rankTasteTvPool,
  readTasteTvSession,
  readTasteTvUiSession,
  selectBalancedSeeds,
  TASTE_TV_QUOTES,
  writeTasteTvSession,
  writeTasteTvUiSession,
  yearEndLabel,
  yearPct
} from './tasteTv';
import type {
  TasteTvDim,
  TasteTvPool,
  TasteTvSavedState,
  TasteTvSeedMeta
} from './tasteTv';
import './tasteTv.css';
import { titled } from '@/features/library/menuTag';

const EMPTY_DIMS: TasteTvDim[] = [];

const KNOB_TICKS = Array.from({ length: 21 }, (_, j) => {
  const tv = j * 5;
  const rad = ((knobAngle(tv) - 90) * Math.PI) / 180;
  const major = j % 5 === 0;
  const r1 = 35;
  const r2 = major ? 42 : 39;
  return {
    tv,
    x1: (Math.cos(rad) * r1).toFixed(1),
    y1: (Math.sin(rad) * r1).toFixed(1),
    x2: (Math.cos(rad) * r2).toFixed(1),
    y2: (Math.sin(rad) * r2).toFixed(1),
    w: major ? '2' : '1.5'
  };
});

const BAND_LAB_DEG = [-60, -25, 25, 60] as const;
const BAND_LAB_R = [46, 52, 52, 46] as const;
const BAND_LAB_TF = [
  'translate(-100%,-50%)',
  'translate(-50%,-50%)',
  'translate(-50%,-50%)',
  'translate(0,-50%)'
] as const;

const YEAR_TICKS = Array.from({ length: 16 }, (_, j) => {
  const y = Y_MIN + j * 5;
  return { y, x: yearPct(y), h: y % 10 === 0 ? '18px' : '10px' };
});

const YEAR_LABELS = [1960, 1980, 2000, 2020].map(y => ({
  y,
  x: yearPct(y),
  label: `'${String(y).slice(2)}`
}));

const yearAtClientX = (clientX: number, rect: DOMRect): number => {
  const span = Math.max(1, rect.width - 20);
  const raw = Y_MIN + ((clientX - rect.left - 10) / span) * (Y_MAX - Y_MIN);
  return Math.round(Math.max(Y_MIN, Math.min(Y_MAX, raw)));
};

function DimStatusIcon({ diff }: { diff: number }) {
  if (Math.abs(diff) < 0.2) {
    return (
      <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3.2 8.4l3.1 3.1 6.5-6.8" />
      </svg>
    );
  }
  if (diff > 0) {
    return (
      <svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
        <path d="M6 2.2l4.4 7H1.6z" />
      </svg>
    );
  }
  return (
    <svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
      <path d="M6 9.8l4.4-7H1.6z" />
    </svg>
  );
}

export type TasteTvContentProps = {
  embedded?: boolean;
  initialSeedId?: number | null;
  initialDials?: number[] | null;
  initialToast?: string | null;
};

export function TasteTvContent({
  embedded = false,
  initialSeedId = null,
  initialDials = null,
  initialToast = null
}: TasteTvContentProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const status = useAppStatus();
  const userView = useUserViewPreview();
  const [userId, setUserId] = useState<string>(() => libraryOwner() || '');
  const navState = location.state as {
    tvSeedId?: number | null;
    tvBand?: number;
    tvChannel?: number;
    tvDrawer?: boolean;
    tvDials?: number[];
    tuneSeedTitle?: string;
  } | null;
  const initialSession = useMemo(() => readTasteTvUiSession(), []);
  const startSeedId = initialSeedId ?? navState?.tvSeedId ?? initialSession.activeSeedId;
  const pendingDialsRef = useRef<{ seedId: number; dials: number[] } | null>(
    startSeedId != null && (initialDials ?? navState?.tvDials)?.length
      ? { seedId: startSeedId, dials: (initialDials ?? navState?.tvDials)! }
      : null
  );

  const [seeds, setSeeds] = useState<TasteTvSeedMeta[]>(() => initialSession.customSeeds);
  const [seedsReady, setSeedsReady] = useState(false);
  const [activeSeedId, setActiveSeedId] = useState<number | null>(startSeedId);
  const [shelvedIds, setShelvedIds] = useState<Set<number>>(() => new Set());
  /** Started, rated or loved since: no longer the list button's to take off. */
  const [theirs, setTheirs] = useState<ReadonlyMap<number, Status>>(() => new Map());

  const [pool, setPool] = useState<TasteTvPool | null>(null);
  const [loadingPool, setLoadingPool] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [savedBySeed, setSavedBySeed] = useState<Record<number, TasteTvSavedState>>(
    () => initialSession.bySeed
  );
  const [bandIdx, setBandIdx] = useState(() => navState?.tvBand ?? initialSession.bandIdx);
  const [channel, setChannel] = useState(() => navState?.tvChannel ?? initialSession.channel);
  const [drawerOpen, setDrawerOpen] = useState(() => navState?.tvDrawer ?? initialSession.drawerOpen);
  const [openMenuSlot, setOpenMenuSlot] = useState<number | null>(null);
  const [flipCount, setFlipCount] = useState(0);
  const [powerCount, setPowerCount] = useState(0);
  const [draggingDim, setDraggingDim] = useState<number | null>(null);
  const [bandDrag, setBandDrag] = useState<number | null>(null);
  const [yearDrag, setYearDrag] = useState<0 | 1 | null>(null);
  const [busyShelf, setBusyShelf] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [emptyTest, setEmptyTest] = useState<'band' | 'years' | 'all' | null>(null);
  const [quoteSeed] = useState<number>(() => Math.floor(Math.random() * 1000));
  const [quoteStep, setQuoteStep] = useState(0);

  // Seed search popover state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<TasteTvSeedMeta[]>([]);
  const [searching, setSearching] = useState(false);

  const toastTimerRef = useRef<number | null>(null);
  const poolReqRef = useRef(0);
  const hydratingIdsRef = useRef<Set<number>>(new Set());
  const dragRef = useRef<{
    dimIdx: number;
    cx: number;
    cy: number;
    ang: number;
    v: number;
    topBefore: number | null;
  } | null>(null);
  const bandDragRef = useRef<{ cx: number; cy: number; x: number; y: number } | null>(null);
  const bandMovedRef = useRef(false);
  const yearDragRef = useRef<{
    rect: DOMRect;
    which: 0 | 1;
    topBefore: number | null;
  } | null>(null);
  const sliderTopRef = useRef<number | null | undefined>(undefined);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const say = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast(msg);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const lastSeedToastRef = useRef<string | null>(null);
  useEffect(() => {
    const msg = initialToast ?? (navState?.tuneSeedTitle ? `Tuned from ${navState.tuneSeedTitle}` : null);
    if (msg && msg !== lastSeedToastRef.current) {
      lastSeedToastRef.current = msg;
      say(msg);
    }
  }, [initialToast, navState?.tuneSeedTitle, say]);

  useEffect(() => {
    if (initialSeedId == null) return;
    if (initialDials?.length) {
      pendingDialsRef.current = { seedId: initialSeedId, dials: initialDials };
    }
    setActiveSeedId(curr => {
      if (curr === initialSeedId) return curr;
      setChannel(0);
      setOpenMenuSlot(null);
      setFlipCount(f => f + 1);
      setPowerCount(p => p + 1);
      return initialSeedId;
    });
  }, [initialSeedId, initialDials]);

  // Persist active seed, band, channel, drawer, and per-seed knobs across navigation.
  useEffect(() => {
    writeTasteTvUiSession({
      activeSeedId,
      bandIdx,
      channel,
      drawerOpen,
      customSeeds: seeds,
      bySeed: savedBySeed
    });
  }, [activeSeedId, bandIdx, channel, drawerOpen, seeds, savedBySeed]);

  // Resolve userId if library hasn't populated libraryOwner() yet.
  useEffect(() => {
    if (userId) return;
    let alive = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (alive && data.user?.id) setUserId(data.user.id);
    });
    return () => {
      alive = false;
    };
  }, [userId]);

  // Load user shelf -> balanced seed buttons + current shelved IDs.
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    const syncLibrary = async () => {
      try {
        const items = await fetchLibrary(userId);
        if (!alive) return;
        setShelvedIds(new Set(items.map(i => i.mediaId)));
        setTheirs(new Map(items.filter(i => !onlyWanted(i)).map(i => [i.mediaId, i.status])));
        const topSeeds = selectBalancedSeeds(items, 5);
        setSeeds(prev => {
          const custom = prev.filter(p => !topSeeds.some(t => t.id === p.id));
          return [...topSeeds, ...custom].slice(0, 6);
        });
        setActiveSeedId(curr => curr ?? topSeeds[0]?.id ?? null);
      } catch (e) {
        if (alive) setError(errText(e, 'Could not load your shelves for Taste TV.'));
      } finally {
        if (alive) setSeedsReady(true);
      }
    };
    void syncLibrary();
    const off = onLibraryChange(() => {
      void syncLibrary();
    });
    return () => {
      alive = false;
      off();
    };
  }, [userId]);

  const dialMenu = useMenu(openMenuSlot !== null, () => setOpenMenuSlot(null));

  // Close knob swap menu or search dropdown on Escape / outside pointerdown.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (openMenuSlot !== null && panelRef.current && !panelRef.current.contains(target)) {
        setOpenMenuSlot(null);
      }
      if (searchOpen && searchWrapRef.current && !searchWrapRef.current.contains(target)) {
        setSearchOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuSlot(null);
        setSearchOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenuSlot, searchOpen]);

  // Debounced seed search across catalog.
  useEffect(() => {
    if (!searchOpen) return;
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchHits([]);
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    const id = window.setTimeout(async () => {
      try {
        const hits = await searchTasteTvSeeds(q, 7);
        if (active) setSearchHits(hits);
      } catch {
        if (active) setSearchHits([]);
      } finally {
        if (active) setSearching(false);
      }
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(id);
    };
  }, [searchOpen, searchQuery]);

  // Fetch pool whenever the active seed changes.
  useEffect(() => {
    if (activeSeedId == null) return;
    const reqId = ++poolReqRef.current;
    setLoadingPool(true);
    setError(null);
    void (async () => {
      try {
        const data = await fetchTasteTvPool(activeSeedId, 24);
        if (reqId !== poolReqRef.current) return;
        setPool(data);
        setSeeds(prev =>
          prev.some(s => s.id === data.seed.id)
            ? prev
            : [
                {
                  id: data.seed.id,
                  title: data.seed.title,
                  kind: data.seed.kind,
                  year: data.seed.year,
                  cover: data.seed.cover
                },
                ...prev
              ].slice(0, 6)
        );
        setSavedBySeed(prev => {
          const cur = prev[data.seed.id];
          const n = data.seed.dims.length;
          const pending =
            pendingDialsRef.current?.seedId === data.seed.id ? pendingDialsRef.current.dials : null;
          if (pending) pendingDialsRef.current = null;
          if (!pending && cur && cur.vals.length === n && cur.slots.length === Math.min(4, n)) {
            return prev;
          }
          const baseSlots = defaultSlots(data.seed.dims);
          const baseVals = data.seed.dims.map(d => d.start);
          if (pending) {
            baseSlots.forEach((dimIdx, slotIdx) => {
              if (pending[slotIdx] != null) baseVals[dimIdx] = clampKnob(pending[slotIdx]!);
            });
          }
          const next = {
            ...prev,
            [data.seed.id]: {
              vals: baseVals,
              slots: baseSlots
            }
          };
          writeTasteTvSession(next);
          return next;
        });

        // Prioritize hydrating the top displayed channels across bands first.
        const initSaved = readTasteTvSession()[data.seed.id];
        const useVals =
          initSaved?.vals && initSaved.vals.length === data.seed.dims.length
            ? initSaved.vals
            : data.seed.dims.map(d => d.start);
        const useYrs = initSaved?.yrs;
        const priorityIds: number[] = [];
        const addMissing = (id: number) => {
          if (!hydratingIdsRef.current.has(id) && !priorityIds.includes(id)) {
            hydratingIdsRef.current.add(id);
            priorityIds.push(id);
          }
        };
        if (!data.seed.cover) addMissing(data.seed.id);
        for (const b of TV_BANDS) {
          for (const c of rankTasteTvPool(data.candidates, useVals, b.kind, undefined, useYrs).slice(0, 4)) {
            if (!c.cover) addMissing(c.id);
          }
        }
        const missingIds = priorityIds.slice(0, 12);
        if (missingIds.length) {
          void hydrateDiscoverCovers(missingIds).then(hydrated => {
            if (reqId !== poolReqRef.current || !Object.keys(hydrated).length) return;
            setPool(curr => {
              if (!curr || curr.seed.id !== data.seed.id) return curr;
              return {
                seed: {
                  ...curr.seed,
                  cover: curr.seed.cover ?? hydrated[curr.seed.id]?.cover ?? null
                },
                candidates: curr.candidates.map(c => ({
                  ...c,
                  cover: c.cover ?? hydrated[c.id]?.cover ?? null
                }))
              };
            });
          });
        }
      } catch (e) {
        if (reqId !== poolReqRef.current) return;
        setError(errText(e, 'Could not tune Taste TV for this title.'));
      } finally {
        if (reqId === poolReqRef.current) setLoadingPool(false);
      }
    })();
  }, [activeSeedId]);

  const dims = pool?.seed.dims ?? EMPTY_DIMS;
  const activeSaved = activeSeedId != null ? savedBySeed[activeSeedId] : undefined;
  const vals = useMemo(() => {
    if (activeSaved && activeSaved.vals.length === dims.length) return activeSaved.vals;
    return dims.map(d => d.start);
  }, [activeSaved, dims]);

  const slots = useMemo(() => {
    const targetLen = Math.min(4, dims.length);
    if (
      activeSaved &&
      activeSaved.slots.length === targetLen &&
      activeSaved.slots.every(i => i >= 0 && i < dims.length)
    ) {
      return activeSaved.slots;
    }
    return defaultSlots(dims);
  }, [activeSaved, dims]);

  const yrs = useMemo<[number, number]>(() => {
    const raw = activeSaved?.yrs;
    if (Array.isArray(raw) && raw.length === 2 && Number.isFinite(raw[0]) && Number.isFinite(raw[1])) {
      const f = Math.max(Y_MIN, Math.min(Y_MAX, Math.round(raw[0])));
      const t = Math.max(f, Math.min(Y_MAX, Math.round(raw[1])));
      return [f, t];
    }
    return [Y_MIN, Y_MAX];
  }, [activeSaved]);

  const band = TV_BANDS[bandIdx] ?? TV_BANDS[0];
  // Normal mode (drawer closed) scores only the 4 themes on the dials; Advanced mode (More tuning open) scores all themes.
  const activeIndices = drawerOpen ? undefined : slots;
  const ranked = useMemo(() => {
    if (!pool) return [];
    if (emptyTest === 'all' || (emptyTest === 'band' && bandIdx !== 0)) return [];
    return rankTasteTvPool(pool.candidates, vals, band.kind, activeIndices, yrs);
  }, [pool, vals, band.kind, activeIndices, yrs, emptyTest, bandIdx]);

  const curIdx = ranked.length ? channel % ranked.length : 0;
  const top = ranked[curIdx] ?? null;

  const activeQuote = useMemo(() => {
    const quotePool = TASTE_TV_QUOTES.filter(q => band.kind === 'all' || q.media === band.kind);
    return (
      quotePool[(quoteSeed + flipCount * 7 + quoteStep) % quotePool.length] ??
      TASTE_TV_QUOTES[0]!
    );
  }, [band.kind, quoteSeed, flipCount, quoteStep]);

  const cycleQuote = () => {
    setQuoteStep(s => s + 1);
  };

  const runEmptyTest = (kind: 'band' | 'years' | 'all' | null) => {
    setEmptyTest(kind);
    setChannel(0);
    setFlipCount(f => f + 1);
    setQuoteStep(s => s + 1);
    if (kind === 'band') {
      if (bandIdx === 0) setBandIdx(1 + ((quoteSeed + flipCount) % 3));
    } else if (kind === 'years') {
      commitYears([1951, 1954], true);
    } else if (kind === 'all') {
      setBandIdx(0);
    } else {
      commitYears([Y_MIN, Y_MAX], true);
    }
  };

  // On-demand hydration whenever knob/channel tuning brings up an unhydrated item.
  useEffect(() => {
    if (!top || top.cover || hydratingIdsRef.current.has(top.id)) return;
    hydratingIdsRef.current.add(top.id);
    const id = top.id;
    void hydrateDiscoverCovers([id]).then(hydrated => {
      const patch = hydrated[id];
      if (!patch?.cover) return;
      setPool(curr =>
        curr
          ? {
              ...curr,
              candidates: curr.candidates.map(c =>
                c.id === id ? { ...c, cover: c.cover ?? patch.cover } : c
              )
            }
          : curr
      );
    });
  }, [top]);

  const commitVals = useCallback(
    (nextVals: number[], quiet: boolean) => {
      if (activeSeedId == null || !pool) return;
      const beforeTop = ranked[0]?.id ?? null;
      const nextRanked = rankTasteTvPool(pool.candidates, nextVals, band.kind, activeIndices, yrs);
      const afterTop = nextRanked[0]?.id ?? null;
      setSavedBySeed(prev => {
        const prevSeed = prev[activeSeedId];
        const curSlots = prevSeed?.slots ?? defaultSlots(pool.seed.dims);
        const next = {
          ...prev,
          [activeSeedId]: { vals: nextVals, slots: curSlots, yrs: prevSeed?.yrs }
        };
        writeTasteTvSession(next);
        return next;
      });
      setChannel(0);
      if (!quiet && beforeTop !== afterTop) {
        setFlipCount(f => f + 1);
      }
    },
    [activeSeedId, pool, ranked, band.kind, activeIndices, yrs]
  );

  const commitYears = useCallback(
    (nextYrs: [number, number], quiet: boolean) => {
      if (activeSeedId == null || !pool) return;
      const beforeTop = quiet ? null : (ranked[0]?.id ?? null);
      const afterTop = quiet
        ? null
        : (rankTasteTvPool(pool.candidates, vals, band.kind, activeIndices, nextYrs)[0]?.id ?? null);
      setSavedBySeed(prev => {
        const prevSeed = prev[activeSeedId];
        const curVals = prevSeed?.vals ?? pool.seed.dims.map(d => d.start);
        const curSlots = prevSeed?.slots ?? defaultSlots(pool.seed.dims);
        const next = {
          ...prev,
          [activeSeedId]: { vals: curVals, slots: curSlots, yrs: nextYrs }
        };
        writeTasteTvSession(next);
        return next;
      });
      setChannel(0);
      if (!quiet && beforeTop !== afterTop) {
        setFlipCount(f => f + 1);
      }
    },
    [activeSeedId, pool, ranked, vals, band.kind, activeIndices]
  );

  const moveYearNeedle = useCallback(
    (which: 0 | 1, rawY: number, quiet: boolean) => {
      const y = Math.max(Y_MIN, Math.min(Y_MAX, Math.round(rawY)));
      const [f, t] = yrs;
      const next: [number, number] = which === 0 ? [Math.min(y, t), t] : [f, Math.max(y, f)];
      if (next[0] === f && next[1] === t) return;
      commitYears(next, quiet);
    },
    [yrs, commitYears]
  );

  const handleYearKey = useCallback(
    (e: React.KeyboardEvent, which: 0 | 1) => {
      const [f, t] = yrs;
      const step = e.shiftKey ? 10 : 1;
      let nextV = which === 0 ? f : t;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') nextV += step;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') nextV -= step;
      else if (e.key === 'PageUp') nextV += 10;
      else if (e.key === 'PageDown') nextV -= 10;
      else if (e.key === 'Home') nextV = Y_MIN;
      else if (e.key === 'End') nextV = Y_MAX;
      else return;
      e.preventDefault();
      moveYearNeedle(which, nextV, false);
    },
    [yrs, moveYearNeedle]
  );

  const setDimVal = useCallback(
    (dimIdx: number, rawNext: number, quiet = false) => {
      const clamped = clampKnob(rawNext);
      if (vals[dimIdx] === clamped) return;
      const next = [...vals];
      next[dimIdx] = clamped;
      commitVals(next, quiet);
    },
    [vals, commitVals]
  );

  const selectSeed = useCallback(
    (seed: TasteTvSeedMeta) => {
      if (seed.id === activeSeedId) return;
      setSeeds(prev => (prev.some(s => s.id === seed.id) ? prev : [seed, ...prev].slice(0, 6)));
      setActiveSeedId(seed.id);
      setChannel(0);
      setOpenMenuSlot(null);
      setFlipCount(f => f + 1);
      setPowerCount(p => p + 1);
    },
    [activeSeedId]
  );

  const handleBand = useCallback(
    (nextIdx: number) => {
      if (nextIdx === bandIdx) return;
      if (emptyTest === 'band') setEmptyTest(null);
      setBandIdx(nextIdx);
      setChannel(0);
      setFlipCount(f => f + 1);
    },
    [bandIdx, emptyTest]
  );

  const handleToggleShelf = async () => {
    if (!top || !userId || busyShelf || theirs.has(top.id)) return;
    const isOnList = shelvedIds.has(top.id);
    setBusyShelf(true);
    try {
      if (isOnList) {
        await removeFromLibrary(userId, top.id);
        setShelvedIds(prev => {
          const next = new Set(prev);
          next.delete(top.id);
          return next;
        });
        say(`${top.title} is off your list`);
      } else {
        await shelveMedia(userId, top.id, STATUS.notStarted);
        setShelvedIds(prev => new Set([...prev, top.id]));
        say(`${top.title} is on your list`);
      }
    } catch (e) {
      say(errText(e, 'Could not update your list'));
    } finally {
      setBusyShelf(false);
    }
  };

  const resetKnobs = () => {
    if (!pool) return;
    commitVals(
      pool.seed.dims.map(d => d.start),
      false
    );
  };

  const linkState = {
    discover: true,
    discoverPath: embedded
      ? `/discover?view=tv${activeSeedId != null ? `&seed=${activeSeedId}` : ''}`
      : '/discover/tv',
    discoverState: {
      tvSeedId: activeSeedId,
      tvBand: bandIdx,
      tvChannel: channel,
      tvDrawer: drawerOpen
    }
  };
  const openCurrentPick = () => {
    if (top) navigate(mediaDetailPath(top.kind, top.id), { state: linkState });
  };

  const restIndices = useMemo(
    () => dims.map((_, i) => i).filter(i => !slots.includes(i)),
    [dims, slots]
  );

  const restSummary = useMemo(() => {
    if (!top || !restIndices.length) return '';
    const close = restIndices.filter(
      i => Math.abs((top.vec[i] ?? 0) - (vals[i] ?? 0) / 100) < 0.2
    ).length;
    const off = restIndices.length - close;
    return `${restIndices.length} more theme${restIndices.length === 1 ? '' : 's'}: ${close} close${off > 0 ? `, ${off} off` : ''}`;
  }, [top, restIndices, vals]);

  const alt = flipCount % 2 ? '2' : '';
  const staticAnim = flipCount ? `tvStatic${alt} 0.42s cubic-bezier(0.22, 1, 0.36, 1) both` : 'none';
  const inAnim = `tvIn${alt} 0.42s ease-out both`;
  const lineAnim = powerCount ? `tvOn${powerCount % 2 ? '2' : ''} 0.45s cubic-bezier(0.5, 0, 0.3, 1) both` : 'none';
  const seedTitleHeader = (pool?.seed.title ?? 'NO SEED').toUpperCase();

  const yearsNarrow = yrs[0] > Y_MIN || yrs[1] < Y_MAX;
  const yearsReadout = formatYearReadout(yrs);
  const yearsAria = yearsNarrow
    ? `Years ${yearEndLabel(yrs[0])} to ${yearEndLabel(yrs[1], true)}. Click for any year`
    : 'Years: any';

  const bandPosDeg = bandDrag ?? BAND_DEG[bandIdx];
  const emptySeedOnly = seedsReady && seeds.length === 0;
  const emptyMsg = emptySeedOnly
    ? 'Rate or favourite a title (or search above with + Pick another) to tune Taste TV.'
    : yearsNarrow
      ? `Nothing ${
          yrs[0] <= Y_MIN
            ? `up to ${yrs[1]}`
            : yrs[1] >= Y_MAX
              ? `from ${yrs[0]} on`
              : yrs[0] === yrs[1]
                ? `from ${yrs[0]}`
                : `from ${yrs[0]}–${yrs[1]}`
        }${bandIdx ? ` on the ${band.label.toLowerCase()} band` : ''} for these dials.`
      : bandIdx
        ? `Nothing on the ${band.label.toLowerCase()} band for these dials.`
        : 'Nothing matches these dials right now.';
  const emptyBtnLabel = yearsNarrow
    ? 'Widen years'
    : bandIdx
      ? 'Show all bands'
      : 'Reset dials';
  const handleEmptyAction = () => {
    setEmptyTest(null);
    if (yearsNarrow) commitYears([Y_MIN, Y_MAX], false);
    else if (bandIdx) handleBand(0);
    else resetKnobs();
  };

  const body = (
    <div className="tv-page">
      {!embedded && (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-2.5">
            <h1 className="tv-h1">Taste TV</h1>
            <span className="tv-sub">
              Pick something you loved, then turn the dials. Up for more of it, down for less.
            </span>
          </div>
          {status?.dev && userView && (
            <button
              type="button"
              onClick={() => setUserViewPreview(false)}
              className="tv-btn tv-ghost tv-sm"
            >
              Dev view
            </button>
          )}
        </div>
      )}

        {/* Tuned from row */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1.5 text-[13px] text-white/50 [@media(max-height:700px)]:sr-only">Tuned from</span>
          {seeds.map(sd => {
            const on = sd.id === activeSeedId;
            return (
              <button
                key={sd.id}
                {...titled({ ...sd, mediaId: sd.id, type: sd.kind })}
                type="button"
                className="tv-seed"
                aria-pressed={on}
                onClick={() => selectSeed(sd)}
              >
                <span
                  data-cv
                  className="tv-cv w-[30px] rounded-[3px]"
                  style={{ background: flatCoverBg(sd.title, sd.kind) }}
                >
                  {sd.cover && <img src={sd.cover} alt="" loading="lazy" />}
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-1.5 text-[11px] font-bold text-white/55">
                    <span
                      className="tv-dot h-1.5 w-1.5"
                      style={{ background: MEDIUM_HEX[sd.kind] }}
                    />
                    {SEED_KIND_LABEL[sd.kind]}
                  </span>
                  <span className="max-w-[170px] truncate text-[15px] font-extrabold">{sd.title}</span>
                </span>
              </button>
            );
          })}

          <div ref={searchWrapRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setSearchOpen(v => !v);
                setSearchQuery('');
              }}
              aria-expanded={searchOpen}
              className="tv-btn tv-ghost tv-sm"
            >
              + Pick another
            </button>
            {searchOpen && (
              <div className="absolute left-0 top-10 z-30 w-72 rounded-panel border border-white/14 bg-raised p-2 shadow-panel">
                <input
                  type="search"
                  autoFocus
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search games, movies, books..."
                  aria-label="Search catalog title to tune"
                  className="h-9 w-full rounded-control border border-line bg-sunk px-3 text-meta text-white outline-none placeholder:text-ink-faint focus:border-coral"
                />
                <div className="mt-1.5 max-h-56 overflow-y-auto">
                  {searching && <p className="px-2 py-2 text-micro text-white/50">Searching…</p>}
                  {!searching && searchQuery.trim().length >= 2 && searchHits.length === 0 && (
                    <p className="px-2 py-2 text-micro text-white/50">No matching analyzed titles.</p>
                  )}
                  {searchHits.map(hit => (
                    <button
                      key={hit.id}
                      {...titled({ ...hit, mediaId: hit.id, type: hit.kind })}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        selectSeed(hit);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2.5 rounded-control px-2 py-1.5 text-left hover:bg-white/7"
                    >
                      <span
                        data-cv
                        className="h-8 w-6 shrink-0 overflow-hidden rounded-[3px]"
                        style={{ background: flatCoverBg(hit.title, hit.kind) }}
                      >
                        {hit.cover && (
                          <img src={hit.cover} alt="" className="h-full w-full object-cover" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-meta font-bold text-white">
                          {hit.title}
                        </span>
                        <span className="flex items-center gap-1.5 text-[11px] text-white/50">
                          <span
                            className="inline-block h-1.5 w-1.5 rounded-[2px]"
                            style={{ background: MEDIUM_HEX[hit.kind] }}
                          />
                          {SEED_KIND_LABEL[hit.kind]}
                          {hit.year ? ` · ${hit.year}` : ''}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-panel border border-coral-soft/35 bg-coral-soft/10 px-4 py-3 text-meta text-coral-soft"
          >
            {error}
          </div>
        )}

        {/* The CRT TV Set */}
        <div className="tv-set">
          <div className="tv-ant" aria-hidden="true">
            <span className="rod l" />
            <span className="rod r" />
            <span className="base" />
          </div>
          <div className="tv-bezel">
            <div className="tv-screen" role="region" aria-live="polite" aria-label="Now showing">
              {loadingPool || (!seedsReady && !pool) ? (
                <div className="tv-content" style={{ gridTemplateColumns: '1fr' }}>
                  <div className="flex flex-col items-center justify-center gap-2 text-center">
                    <span className="font-mono text-[14px] font-extrabold tracking-[0.12em] text-white/60">
                      WARMING TUBE…
                    </span>
                    <span className="text-[13px] text-white/45">
                      Loading theme vectors across games, movies, and books.
                    </span>
                  </div>
                </div>
              ) : top && pool && dims.length > 0 ? (
                <div key={`${pool.seed.id}:${top.id}:${flipCount}`} {...titled({ ...top, mediaId: top.id, type: top.kind })} className="tv-content" style={{ animation: inAnim }}>
                  <button
                    type="button"
                    data-cv
                    onClick={openCurrentPick}
                    className="tv-cv w-full cursor-pointer border-0 p-0 text-left"
                    style={{ background: flatCoverBg(top.title, top.kind) }}
                    aria-label={`Open ${top.title} details`}
                  >
                    {top.cover ? (
                      <img src={top.cover} alt={top.title} />
                    ) : (
                      <span className="tv-cvt" style={{ fontSize: 22 }}>
                        {top.title}
                      </span>
                    )}
                  </button>

                  <div className="flex min-w-0 max-w-[560px] flex-col gap-3.5">
                    <span className="flex items-center gap-2 text-[13px] text-white/65">
                      <span className="tv-dot" style={{ background: MEDIUM_HEX[top.kind] }} />
                      {SEED_KIND_LABEL[top.kind]}
                      {top.year ? ` · ${top.year}` : ''}
                    </span>

                    <button
                      type="button"
                      onClick={openCurrentPick}
                      className="cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[36px] font-extrabold leading-[1.05] tracking-[-0.01em] text-white hover:underline hover:decoration-white/35 hover:underline-offset-4"
                    >
                      {top.title}
                    </button>

                    <span className="line-clamp-2 text-[14px] leading-[1.5] text-white/78">
                      {explainTasteTvMatch(top, dims, pool.seed.title, activeIndices, vals)}
                    </span>

                    <div className="mt-0.5 flex flex-col gap-2">
                      <span className="flex items-center gap-1.5 text-[13px] text-white/60">
                        <i aria-hidden className="h-[11px] w-0.5 rounded-sm bg-white" /> your dial
                        <span className="ml-2.5 flex"><DimStatusIcon diff={0} /></span> close
                        <span className="ml-2.5 flex"><DimStatusIcon diff={1} /></span> has more
                        <span className="ml-2.5 flex"><DimStatusIcon diff={-1} /></span> has less
                      </span>
                      {slots.map(dimIdx => {
                        const dim = dims[dimIdx];
                        if (!dim) return null;
                        const pickVal = top.vec[dimIdx] ?? 0;
                        const wantVal = vals[dimIdx] ?? 50;
                        const diff = pickVal - wantVal / 100;
                        const ok = Math.abs(diff) < 0.2;
                        return (
                          <div
                            key={dim.id}
                            className="grid grid-cols-[minmax(0,170px)_1fr_18px] items-center gap-3.5 text-[13px] text-white/65"
                          >
                            <span className="truncate" title={dim.name}>
                              {dim.name}
                            </span>
                            <span className="tv-mk">
                              <span className="tv-bar block">
                                <span
                                  style={{
                                    width: `${Math.round(pickVal * 100)}%`,
                                    background: ok ? '#7BDCA0' : 'rgba(255,255,255,0.4)'
                                  }}
                                />
                              </span>
                              <em style={{ left: `${wantVal}%` }} />
                            </span>
                            <span
                              className="flex justify-end font-bold"
                              style={{ color: ok ? '#7BDCA0' : 'rgba(255,255,255,0.45)' }}
                            >
                              <DimStatusIcon diff={diff} />
                              <span className="sr-only">{ok ? 'Close to your dial' : diff > 0 ? 'Has more than your dial' : 'Has less than your dial'}</span>
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {drawerOpen && restSummary && (
                      <span className="-mt-1 text-[13px] text-white/50">{restSummary}</span>
                    )}

                    <div className="mt-1 flex items-center gap-2.5">
                      <button
                        type="button"
                        disabled={busyShelf || theirs.has(top.id)}
                        onClick={handleToggleShelf}
                        className={`tv-btn tv-sm ${shelvedIds.has(top.id) ? 'tv-on' : 'tv-main'}`}
                      >
                        {shelvedIds.has(top.id) ? `✓ ${(theirs.get(top.id) ?? STATUS.notStarted) !== STATUS.notStarted ? statusLabel(theirs.get(top.id)!, top.kind) : 'On your list'}` : statusLabel(STATUS.notStarted, top.kind)}
                      </button>
                      <button
                        type="button"
                        disabled={ranked.length <= 1}
                        onClick={() => {
                          setChannel(c => c + 1);
                          setFlipCount(f => f + 1);
                        }}
                        className="tv-btn tv-ghost tv-sm"
                      >
                        Next channel ›
                      </button>
                      <span className="ml-auto text-[22px] font-extrabold tabular-nums">
                        {top.matchPct}%
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="tv-nosig">
                  <div className="tv-snow" />
                  <div className="tv-roll" />
                  <div className="tv-plate">
                    <b>{emptySeedOnly ? 'NEED A SEED' : 'NO SIGNAL'}</b>
                    {!emptySeedOnly && (
                      <>
                        <q className="tv-q">{activeQuote.line}</q>
                        <cite className="tv-qs">
                          <i style={{ background: MEDIUM_HEX[activeQuote.media] }} />
                          {(activeQuote.isOriginal ? '' : 'Not quite ') + activeQuote.source}
                        </cite>
                      </>
                    )}
                    <span className="tv-qm">{emptyMsg}</span>
                    {!emptySeedOnly && (
                      <div className="tv-qa">
                        <button
                          type="button"
                          className="tv-btn tv-ghost tv-sm"
                          onClick={handleEmptyAction}
                        >
                          {emptyBtnLabel}
                        </button>
                        <button
                          type="button"
                          className="tv-qn"
                          onClick={cycleQuote}
                          aria-label="Show another line"
                        >
                          Another line ↻
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div key={`st-${flipCount}`} className="tv-static" style={{ animation: staticAnim }} />
              <div key={`pw-${powerCount}`} className="tv-line" style={{ animation: lineAnim }} />
              <div className="tv-scan" />
              <div className="tv-vig" />
            </div>
          </div>

          {/* Right control panel */}
          <div ref={panelRef} className="tv-panel">
            <div className="tv-chan">
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={ranked.length <= 1}
                  aria-label="Previous channel"
                  onClick={() => {
                    if (ranked.length <= 1) return;
                    setChannel(c => (c - 1 + ranked.length) % ranked.length);
                    setFlipCount(f => f + 1);
                  }}
                  className="tv-chbtn"
                >
                  ‹
                </button>
                <span>{`CH ${String(ranked.length ? curIdx + 1 : 0).padStart(2, '0')}`}</span>
                <button
                  type="button"
                  disabled={ranked.length <= 1}
                  aria-label="Next channel"
                  onClick={() => {
                    if (ranked.length <= 1) return;
                    setChannel(c => (c + 1) % ranked.length);
                    setFlipCount(f => f + 1);
                  }}
                  className="tv-chbtn"
                >
                  ›
                </button>
              </div>
              <span className="min-w-0 truncate text-white/55">{seedTitleHeader}</span>
            </div>

            <div data-tour="dials" className="tv-knobs">
              {slots.map((dimIdx, slotIdx) => {
                const dim = dims[dimIdx];
                if (!dim) return null;
                const val = vals[dimIdx] ?? 50;
                const word = knobWord(val);
                const dragging = draggingDim === dimIdx;
                const menuOpen = openMenuSlot === slotIdx;
                return (
                  <div key={`${dim.id}:${slotIdx}`} className="tv-knob">
                    <span className="tv-kl">
                      <button
                        // kept after it closes, which is when the focus comes back here
                        ref={el => { if (el && menuOpen) dialMenu.trigger.current = el; }}
                        type="button"
                        className="tv-klb"
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        aria-label={`Change what this dial turns: ${dim.name}`}
                        onClick={() => setOpenMenuSlot(menuOpen ? null : slotIdx)}
                      >
                        <span className="line-clamp-2">{dim.name.toUpperCase()}</span>
                        <svg
                          width="9"
                          height="9"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          aria-hidden="true"
                          className="shrink-0"
                        >
                          <path d="M6 9l6 6 6-6" />
                        </svg>
                      </button>
                    </span>

                    {menuOpen && (
                      <div
                        ref={dialMenu.menu}
                        onKeyDown={dialMenu.onKeyDown}
                        className="tv-kmenu"
                        role="menu"
                        aria-label="Theme for this dial"
                        style={slotIdx % 2 === 1 ? { left: 'auto', right: -6 } : { left: -6 }}
                      >
                        <span className="px-2.5 pt-1.5 pb-1 text-[11px] font-extrabold tracking-[0.08em] text-white/45">
                          THIS DIAL TURNS
                        </span>
                        {dims.map((opt, oi) => {
                          const onKnob = slots.includes(oi);
                          const mine = oi === dimIdx;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="menuitemradio"
                              aria-checked={mine}
                              data-current={mine}
                              aria-disabled={onKnob}
                              className="tv-kopt"
                              onClick={() => {
                                if (onKnob || activeSeedId == null || !pool) return;
                                const nextSlots = [...slots];
                                nextSlots[slotIdx] = oi;
                                setSavedBySeed(prev => {
                                  const next = {
                                    ...prev,
                                    [activeSeedId]: {
                                      vals,
                                      slots: nextSlots,
                                      yrs: prev[activeSeedId]?.yrs
                                    }
                                  };
                                  writeTasteTvSession(next);
                                  return next;
                                });
                                setOpenMenuSlot(null);
                                say(`${opt.name} is on a dial now`);
                              }}
                            >
                              <span className="flex-1 truncate">{opt.name}</span>
                              <span
                                className="text-[11px]"
                                style={{
                                  color: mine ? '#FF7171' : 'rgba(255,255,255,0.4)'
                                }}
                              >
                                {mine ? 'Here' : onKnob ? 'On a dial' : String(vals[oi] ?? 0)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div
                      className="tv-kw"
                      role="slider"
                      tabIndex={0}
                      aria-label={dim.name}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={val}
                      aria-valuetext={word}
                      data-drag={dragging ? 'true' : 'false'}
                      onPointerDown={e => {
                        if (e.button && e.button !== 0) return;
                        const el = e.currentTarget;
                        try {
                          el.setPointerCapture(e.pointerId);
                        } catch {}
                        el.focus();
                        const r = el.getBoundingClientRect();
                        const cx = r.left + r.width / 2;
                        const cy = r.top + r.height / 2;
                        const ang = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
                        dragRef.current = {
                          dimIdx,
                          cx,
                          cy,
                          ang,
                          v: val,
                          topBefore: ranked[0]?.id ?? null
                        };
                        setDraggingDim(dimIdx);
                      }}
                      onPointerMove={e => {
                        const d = dragRef.current;
                        if (!d || d.dimIdx !== dimIdx) return;
                        if ((e.clientX - d.cx) ** 2 + (e.clientY - d.cy) ** 2 < 64) return;
                        const a = (Math.atan2(e.clientY - d.cy, e.clientX - d.cx) * 180) / Math.PI;
                        let delta = a - d.ang;
                        if (delta > 180) delta -= 360;
                        if (delta < -180) delta += 360;
                        d.ang = a;
                        d.v = Math.max(0, Math.min(100, d.v + delta / 2.7));
                        setDimVal(dimIdx, d.v, true);
                      }}
                      onPointerUp={() => {
                        const d = dragRef.current;
                        if (!d || d.dimIdx !== dimIdx) return;
                        dragRef.current = null;
                        setDraggingDim(null);
                        if (ranked[0]?.id !== d.topBefore) setFlipCount(f => f + 1);
                      }}
                      onPointerCancel={() => {
                        dragRef.current = null;
                        setDraggingDim(null);
                      }}
                      onWheel={e => {
                        e.preventDefault();
                        setDimVal(dimIdx, val - Math.sign(e.deltaY) * 5, false);
                      }}
                      onKeyDown={e => {
                        const step = {
                          ArrowUp: 5,
                          ArrowRight: 5,
                          ArrowDown: -5,
                          ArrowLeft: -5,
                          PageUp: 20,
                          PageDown: -20
                        }[e.key];
                        if (step !== undefined) {
                          e.preventDefault();
                          setDimVal(dimIdx, val + step, false);
                        } else if (e.key === 'Home') {
                          e.preventDefault();
                          setDimVal(dimIdx, 0, false);
                        } else if (e.key === 'End') {
                          e.preventDefault();
                          setDimVal(dimIdx, 100, false);
                        }
                      }}
                      onDoubleClick={() => setDimVal(dimIdx, dim.start, false)}
                    >
                      <svg width="88" height="88" viewBox="-44 -44 88 88" aria-hidden="true">
                        {KNOB_TICKS.map(tk => (
                          <line
                            key={tk.tv}
                            x1={tk.x1}
                            y1={tk.y1}
                            x2={tk.x2}
                            y2={tk.y2}
                            stroke={tk.tv <= val ? '#FF7171' : 'rgba(255,255,255,0.16)'}
                            strokeWidth={tk.w}
                            strokeLinecap="round"
                          />
                        ))}
                      </svg>
                      <div
                        className="tv-cap"
                        style={{
                          transform: `rotate(${knobAngle(val).toFixed(1)}deg)`,
                          transition: dragging
                            ? 'transform 70ms linear'
                            : 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)'
                        }}
                      >
                        <i />
                        <b />
                      </div>
                    </div>

                    <div className="tv-kv-row">
                      <button
                        type="button"
                        className="tv-kstep"
                        disabled={val <= 0}
                        aria-label={`Less ${dim.name}`}
                        onClick={() => setDimVal(dimIdx, val - 25, false)}
                      >
                        -
                      </button>
                      <span className="tv-kv" style={dragging ? { color: '#fff' } : undefined}>
                        {dragging ? `${val}%` : word}
                      </span>
                      <button
                        type="button"
                        className="tv-kstep"
                        disabled={val >= 100}
                        aria-label={`More ${dim.name}`}
                        onClick={() => setDimVal(dimIdx, val + 25, false)}
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Band chicken-head dial + More tuning rocker */}
            <div className="tv-row2">
              <div className="tv-bwrap" role="radiogroup" aria-label="Band">
                <svg className="tv-scale" viewBox="0 0 170 92" aria-hidden="true">
                  {Array.from({ length: 9 }, (_, j) => {
                    const deg = -80 + j * 20;
                    const major = BAND_DEG.includes(deg as (typeof BAND_DEG)[number]);
                    const near = major && Math.abs(bandPosDeg - deg) < 10;
                    const rad = (deg * Math.PI) / 180;
                    const r1 = major ? 32 : 33;
                    const r2 = major ? 39 : 36;
                    return (
                      <line
                        key={deg}
                        x1={(85 + Math.sin(rad) * r1).toFixed(1)}
                        y1={(60 - Math.cos(rad) * r1).toFixed(1)}
                        x2={(85 + Math.sin(rad) * r2).toFixed(1)}
                        y2={(60 - Math.cos(rad) * r2).toFixed(1)}
                        stroke={
                          near ? '#FF7171' : major ? 'rgba(243,236,230,0.4)' : 'rgba(243,236,230,0.2)'
                        }
                        strokeWidth={major ? '2.2' : '1.4'}
                        strokeLinecap="round"
                      />
                    );
                  })}
                </svg>

                {TV_BANDS.map((b, i) => {
                  const on = bandIdx === i;
                  const rad = (BAND_LAB_DEG[i] * Math.PI) / 180;
                  const r = BAND_LAB_R[i];
                  return (
                    <button
                      key={b.kind}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      className="tv-blab"
                      style={{
                        left: `${(85 + Math.sin(rad) * r).toFixed(1)}px`,
                        top: `${(60 - Math.cos(rad) * r).toFixed(1)}px`,
                        transform: BAND_LAB_TF[i],
                        color: on ? '#FF7171' : 'rgba(243,236,230,0.7)'
                      }}
                      onClick={() => handleBand(i)}
                    >
                      {b.label}
                    </button>
                  );
                })}

                <button
                  type="button"
                  className="tv-bcap"
                  aria-label="Band dial"
                  style={{
                    transform: `rotate(${bandPosDeg}deg)`,
                    transition: bandDrag !== null ? 'none' : undefined
                  }}
                  onPointerDown={e => {
                    if (e.button && e.button !== 0) return;
                    const el = e.currentTarget;
                    try {
                      el.setPointerCapture(e.pointerId);
                    } catch {}
                    const r = el.getBoundingClientRect();
                    bandDragRef.current = {
                      cx: r.left + r.width / 2,
                      cy: r.top + r.height / 2,
                      x: e.clientX,
                      y: e.clientY
                    };
                    bandMovedRef.current = false;
                  }}
                  onPointerMove={e => {
                    const d = bandDragRef.current;
                    if (!d) return;
                    if (!bandMovedRef.current && (e.clientX - d.x) ** 2 + (e.clientY - d.y) ** 2 < 25) {
                      return;
                    }
                    bandMovedRef.current = true;
                    const deg = (Math.atan2(e.clientX - d.cx, -(e.clientY - d.cy)) * 180) / Math.PI;
                    const clamped = Math.max(-72, Math.min(72, deg));
                    setBandDrag(clamped);
                    let best = 0;
                    BAND_DEG.forEach((p, idx) => {
                      if (Math.abs(clamped - p) < Math.abs(clamped - BAND_DEG[best])) best = idx;
                    });
                    if (best !== bandIdx) handleBand(best);
                  }}
                  onPointerUp={() => {
                    if (!bandDragRef.current) return;
                    bandDragRef.current = null;
                    setBandDrag(null);
                  }}
                  onPointerCancel={() => {
                    bandDragRef.current = null;
                    bandMovedRef.current = false;
                    setBandDrag(null);
                  }}
                  onClick={() => {
                    if (bandMovedRef.current) {
                      bandMovedRef.current = false;
                      return;
                    }
                    handleBand((bandIdx + 1) % TV_BANDS.length);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                      e.preventDefault();
                      handleBand(Math.min(TV_BANDS.length - 1, bandIdx + 1));
                    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                      e.preventDefault();
                      handleBand(Math.max(0, bandIdx - 1));
                    }
                  }}
                >
                  <span className="base" />
                  <span className="head" />
                </button>
              </div>

              {restIndices.length > 0 && (
                <button
                  type="button"
                  className="tv-rock"
                  aria-expanded={drawerOpen}
                  aria-controls="tv-back"
                  aria-label={`More tuning: ${restIndices.length} more theme${restIndices.length === 1 ? '' : 's'}`}
                  onClick={() => {
                    setDrawerOpen(!drawerOpen);
                    setOpenMenuSlot(null);
                  }}
                >
                  <b>
                    <small style={{ top: 6 }}>ON</small>
                    <small style={{ bottom: 6 }}>OFF</small>
                    <i />
                  </b>
                  <em>MORE TUNING</em>
                </button>
              )}
            </div>

            {/* Years tuning window */}
            <div className="tv-yr">
              <div className="tv-yrh">
                <span className="lab">YEARS</span>
                <button
                  type="button"
                  className="tv-yrr"
                  data-narrow={yearsNarrow ? 'true' : 'false'}
                  aria-label={yearsAria}
                  onClick={() => {
                    if (yearsNarrow) commitYears([Y_MIN, Y_MAX], false);
                  }}
                >
                  {yearsReadout}
                </button>
              </div>

              <div
                className="tv-yw"
                onDoubleClick={() => {
                  if (yearsNarrow) commitYears([Y_MIN, Y_MAX], false);
                }}
                onPointerDown={e => {
                  if (e.button && e.button !== 0) return;
                  const el = e.currentTarget;
                  try {
                    el.setPointerCapture(e.pointerId);
                  } catch {}
                  const rect = el.getBoundingClientRect();
                  const y = yearAtClientX(e.clientX, rect);
                  const handleAttr = (e.target as HTMLElement | null)
                    ?.closest('[data-which]')
                    ?.getAttribute('data-which');
                  const close = Math.abs(yrs[1] - yrs[0]) <= 5;
                  const upperHalf = e.clientY - rect.top < rect.height / 2;
                  const which: 0 | 1 = close
                    ? upperHalf
                      ? 0
                      : 1
                    : handleAttr === '0'
                      ? 0
                      : handleAttr === '1'
                        ? 1
                        : Math.abs(y - yrs[0]) <= Math.abs(y - yrs[1])
                          ? 0
                          : 1;
                  yearDragRef.current = { rect, which, topBefore: ranked[0]?.id ?? null };
                  setYearDrag(which);
                  moveYearNeedle(which, y, true);
                }}
                onPointerMove={e => {
                  const d = yearDragRef.current;
                  if (!d) return;
                  const y = yearAtClientX(e.clientX, d.rect);
                  const [f, t] = yrs;
                  if (d.which === 0 && y > t) {
                    commitYears([t, y], true);
                    d.which = 1;
                    setYearDrag(1);
                  } else if (d.which === 1 && y < f) {
                    commitYears([y, f], true);
                    d.which = 0;
                    setYearDrag(0);
                  } else {
                    moveYearNeedle(d.which, y, true);
                  }
                }}
                onPointerUp={() => {
                  const d = yearDragRef.current;
                  if (!d) return;
                  yearDragRef.current = null;
                  setYearDrag(null);
                  if (ranked[0]?.id !== d.topBefore) setFlipCount(f => f + 1);
                }}
                onPointerCancel={() => {
                  yearDragRef.current = null;
                  setYearDrag(null);
                }}
              >
                {YEAR_TICKS.map(tk => (
                  <span key={tk.y} className="tk" style={{ left: tk.x, height: tk.h }} />
                ))}
                {YEAR_LABELS.map(lb => (
                  <span key={lb.y} className="yl" style={{ left: lb.x }}>
                    {lb.label}
                  </span>
                ))}
                <span className="out" style={{ left: 0, width: yearPct(yrs[0]) }} />
                <span className="out" style={{ left: yearPct(yrs[1]), right: 0 }} />
                <span
                  className="tv-nd"
                  data-which="0"
                  data-on={yearDrag === 0 ? 'true' : 'false'}
                  role="slider"
                  tabIndex={0}
                  aria-label="Oldest year"
                  aria-valuemin={Y_MIN}
                  aria-valuemax={Y_MAX}
                  aria-valuenow={yrs[0]}
                  aria-valuetext={yrs[0] <= Y_MIN ? 'Any year' : String(yrs[0])}
                  style={{ left: yearPct(yrs[0]) }}
                  onKeyDown={e => handleYearKey(e, 0)}
                />
                <span
                  className="tv-nd"
                  data-which="1"
                  data-on={yearDrag === 1 ? 'true' : 'false'}
                  role="slider"
                  tabIndex={0}
                  aria-label="Newest year"
                  aria-valuemin={Y_MIN}
                  aria-valuemax={Y_MAX}
                  aria-valuenow={yrs[1]}
                  aria-valuetext={yrs[1] >= Y_MAX ? 'Now' : String(yrs[1])}
                  style={{ left: yearPct(yrs[1]) }}
                  onKeyDown={e => handleYearKey(e, 1)}
                />
                {yearDrag !== null && (
                  <span
                    className="tv-ytag"
                    style={{
                      left: `clamp(20px, ${yearPct(yearDrag === 0 ? yrs[0] : yrs[1])}, calc(100% - 20px))`
                    }}
                  >
                    {yearDrag === 1 && yrs[1] >= Y_MAX
                      ? 'NOW'
                      : String(yearDrag === 0 ? yrs[0] : yrs[1])}
                  </span>
                )}
              </div>

              <div className="tv-yends" aria-hidden="true">
                <span>‹ OLDER</span>
                <span>NEWER ›</span>
              </div>
            </div>

            <div className="tv-foot">
              <button
                type="button"
                className="tv-reset"
                disabled={!pool || dims.length === 0}
                onClick={resetKnobs}
              >
                <i />
                Reset dials
              </button>
              <span className="tv-pwr" aria-hidden="true">
                POWER
                <span className="tv-led" />
              </span>
            </div>
          </div>
        </div>

        {/* More tuning drawer */}
        {restIndices.length > 0 && pool && (
          <div
            className="tv-drawer"
            id="tv-back"
            inert={!drawerOpen}
            style={{
              gridTemplateRows: drawerOpen ? '1fr' : '0fr',
              opacity: drawerOpen ? 1 : 0,
              visibility: drawerOpen ? 'visible' : 'hidden'
            }}
            aria-hidden={!drawerOpen}
          >
            <div>
              <div className="flex flex-col gap-4 px-6 pt-9 pb-6 lg:px-10 lg:pt-11">
                <div className="flex flex-wrap items-baseline justify-between gap-2 lg:gap-4">
                  <span className="font-mono text-[13px] font-extrabold tracking-[0.1em] text-white/65">
                    MORE TUNING
                  </span>
                  <span className="text-[13px] text-white/60">
                    {`These start at ${pool.seed.title}’s own levels. Swap any of them onto a dial from its label.`}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-x-12 gap-y-3.5 lg:grid-cols-2">
                  {restIndices.map(dimIdx => {
                    const dim = dims[dimIdx];
                    if (!dim) return null;
                    const v = vals[dimIdx] ?? 50;
                    const word = knobWord(v);
                    return (
                      <label key={dim.id} className="tv-sl">
                        <span className="truncate text-[13px] font-bold">{dim.name}</span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={v}
                          aria-valuetext={word}
                          tabIndex={drawerOpen ? 0 : -1}
                          onPointerDown={() => {
                            sliderTopRef.current = ranked[0]?.id ?? null;
                          }}
                          onChange={e => setDimVal(dimIdx, Number(e.target.value), true)}
                          onPointerUp={() => {
                            const prevTop = sliderTopRef.current;
                            sliderTopRef.current = undefined;
                            if (prevTop !== undefined && ranked[0]?.id !== prevTop) {
                              setFlipCount(f => f + 1);
                            }
                          }}
                          onKeyUp={() => {
                            const prevTop = sliderTopRef.current;
                            sliderTopRef.current = undefined;
                            if (prevTop !== undefined && ranked[0]?.id !== prevTop) {
                              setFlipCount(f => f + 1);
                            }
                          }}
                        />
                        <span className="whitespace-nowrap text-right font-mono text-[11px] font-bold text-white/55">
                          {`${v} · ${word}`}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        <span className="mt-7 self-center text-[13px] text-white/60">
          Grab a dial and turn it: clockwise for more, anticlockwise for less. Scroll or arrow keys work too; double-click resets one.
        </span>

        {status?.dev && !userView && (
          <div className="tv-test" role="group" aria-label="Test the empty screen">
            <span className="tv-test-l">TEST · NO SIGNAL</span>
            {(
              [
                ['band', 'Empty band'],
                ['years', 'Empty years'],
                ['all', 'Nothing at all'],
                [null, 'Back to normal']
              ] as const
            ).map(([k, label]) => (
              <button
                key={label}
                type="button"
                aria-pressed={k !== null && emptyTest === k}
                onClick={() => runEmptyTest(k)}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {toast && (
          <div className="tv-toast" role="status">
            {toast}
          </div>
        )}
      </div>
  );

  return body;
}

export default function TasteTvPage() {
  const navigate = useNavigate();
  return (
    <div className="h-full overflow-y-auto bg-ground pl-4.5">
      <HiddenRail label="Back to discover" onBack={() => navigate('/discover')} />
      <TasteTvContent />
    </div>
  );
}
