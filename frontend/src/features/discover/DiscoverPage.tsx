import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { openAdd } from '@/app/layout/LiquidAdd';
import { MainTopNav, markDiscoverSeen } from '@/components/MainTopNav';
import { Check, ChevronLeft, ChevronRight, Close } from '@/components/icons';
import {
  CORAL,
  Cover,
  DASHED,
  GHOST,
  ICON,
  PILL,
  QUIET,
  activeEdge
} from '@/components/controls';
import { exportMlDebugReport } from '@/features/dev/mlReport';
import { DISCOVER_AT } from '@/features/home/homeData';
import { forgetCommunity } from '@/features/home/widgets/data';
import { fetchLibrary, libraryOwner, shelveMedia } from '@/features/library/api';
import { errText, statusLabel } from '@/features/library/labels';
import type { MediaType } from '@/features/library/labels';
import { STATUS } from '@/features/library/shelf';
import { setUserViewPreview, useAppStatus, useUserViewPreview } from '@/lib/appStatus';
import { supabase } from '@/lib/supabaseClient';
import { ConstellationCanvas } from './ConstellationCanvas';
import { LatentMapCanvas } from './LatentMapCanvas';
import { ConstellationLoading, ConstellationQuickSkeleton, NightSky } from './NightSky';
import { TasteTvContent } from './TasteTvPage';
import { selectBalancedSeeds } from './tasteTv';
import {
  MEDIUM_HEX,
  MEDIUM_NAME,
  dismissRecommendation,
  fetchConstellation,
  fetchSvdMap,
  fetchTasteDna,
  hydrateDiscoverCovers,
  mediaDetailPath,
  refillDiscoverCatalog
} from './api';
import type { ConstellationPick, DiscoverFilter, SvdMapNode, TasteDnaItem } from './api';

const FILTERS: { value: DiscoverFilter; label: string; dot?: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'game', label: 'Games', dot: MEDIUM_HEX.game },
  { value: 'movie', label: 'Movies', dot: MEDIUM_HEX.movie },
  { value: 'book', label: 'Books', dot: MEDIUM_HEX.book }
];

const FORMED_KEY = 'ra:discover:formed:v1';

const hasFormedBefore = (): boolean => {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(FORMED_KEY) === '1';
  } catch {
    return false;
  }
};

type DiscoverNavState = {
  filter?: DiscoverFilter;
  view?: 'constellation' | 'map';
  selectedId?: number | null;
  tvDials?: number[];
  tuneSeedTitle?: string;
};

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
  const [picks, setPicks] = useState<ConstellationPick[]>([]);

  useEffect(() => {
    if (userId && picks.length) {
      markDiscoverSeen(userId, picks.map(p => p.pickId));
    }
  }, [userId, picks]);
  const [mapNodes, setMapNodes] = useState<SvdMapNode[]>([]);
  const [dna, setDna] = useState<TasteDnaItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(() => navState?.selectedId ?? null);
  const [shelvedIds, setShelvedIds] = useState<ReadonlySet<number>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [loaderKind, setLoaderKind] = useState<'long' | 'quick'>(() =>
    hasFormedBefore() ? 'quick' : 'long'
  );
  const [holdLoader, setHoldLoader] = useState(false);
  const [revealKey, setRevealKey] = useState(0);
  const [ratingCount, setRatingCount] = useState<number | null>(null);
  const [seedKinds, setSeedKinds] = useState<MediaType[] | undefined>(undefined);
  const [skySize, setSkySize] = useState({ w: 860, h: 620 });
  const [busyAction, setBusyAction] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [exportingReport, setExportingReport] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const loadReqRef = useRef(0);
  const loadStartRef = useRef(0);
  const mountedFilterRef = useRef<DiscoverFilter | null>(null);
  const holdTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!userId || typeof fetchLibrary !== 'function') return;
    let alive = true;
    void fetchLibrary(userId)
      .then(items => {
        if (!alive) return;
        const rated = items.filter(i => i.rating > 0).length;
        setRatingCount(rated || items.length);
        const seeds = selectBalancedSeeds(items, 6);
        if (seeds.length) setSeedKinds(seeds.map(s => s.kind));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [userId]);

  useEffect(() => {
    const el = mainRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => {
      const box = entries[0]?.contentRect;
      if (box && box.width > 0 && box.height > 0) {
        setSkySize({ w: Math.round(box.width), h: Math.round(box.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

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
    loadStartRef.current = performance.now();
    setLoaderKind(kind);
    setHoldLoader(false);
    setLoading(true);
    setError(null);
    setMapError(null);
    try {
      const [rows, taste] = await Promise.all([
        fetchConstellation(activeFilter, 6, 2),
        fetchTasteDna(5)
      ]);
      if (reqId !== loadReqRef.current) return;
      setPicks(rows);
      setDna(taste);
      if (kind === 'long') {
        try {
          localStorage.setItem(FORMED_KEY, '1');
        } catch {
          // Ignore private-mode storage errors.
        }
      }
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
      }
    } finally {
      if (reqId === loadReqRef.current) {
        const elapsed = performance.now() - loadStartRef.current;
        const minMs = kind === 'long' ? 1000 : 400;
        if (elapsed >= 60 && elapsed < minMs) {
          setHoldLoader(true);
          holdTimerRef.current = window.setTimeout(() => {
            if (reqId !== loadReqRef.current) return;
            setHoldLoader(false);
            if (kind === 'quick') setRevealKey(k => k + 1);
          }, Math.round(minMs - elapsed));
        } else if (kind === 'quick' && elapsed >= minMs) {
          setRevealKey(k => k + 1);
        }
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const isInitial = mountedFilterRef.current === null;
    mountedFilterRef.current = filter;
    const kind: 'long' | 'quick' = isInitial && !hasFormedBefore() ? 'long' : 'quick';
    void load(filter, kind);
  }, [filter, load]);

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

  const selectedIndex = useMemo(
    () => picks.findIndex(p => p.pickId === selectedId),
    [picks, selectedId]
  );
  const selected = selectedIndex >= 0 ? picks[selectedIndex] : picks[0] ?? null;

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
      .slice(0, 5);
  }, [selected]);

  const mediaLinkState = useMemo(
    () => ({ discover: true, discoverState: { filter, view: activeView, selectedId } }),
    [filter, activeView, selectedId]
  );

  const openMedia = useCallback(
    (kind: MediaType, id: number) => navigate(mediaDetailPath(kind, id), { state: mediaLinkState }),
    [navigate, mediaLinkState]
  );

  const stepPick = useCallback(
    (delta: -1 | 1) => {
      if (!picks.length) return;
      const idx = selectedIndex < 0 ? 0 : selectedIndex;
      const next = (idx + delta + picks.length) % picks.length;
      setSelectedId(picks[next].pickId);
    },
    [picks, selectedIndex]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowLeft') stepPick(-1);
      else if (e.key === 'ArrowRight') stepPick(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepPick]);

  const handleAddToShelf = async () => {
    if (!userId || !selected || busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      await shelveMedia(userId, selected.pickId, STATUS.notStarted);
      forgetCommunity();
      setShelvedIds(prev => new Set(prev).add(selected.pickId));
    } catch (e) {
      setError(errText(e, 'Could not add that title to your shelf.'));
    } finally {
      setBusyAction(false);
    }
  };

  const handleDismiss = async () => {
    if (!selected || busyAction) return;
    const target = selected;
    const nextIdx = selectedIndex >= 0 && selectedIndex + 1 < picks.length ? selectedIndex + 1 : 0;
    const nextId = picks.filter(p => p.pickId !== target.pickId)[nextIdx]?.pickId ?? null;
    setBusyAction(true);
    setError(null);
    try {
      await dismissRecommendation(target.pickId, target.seedId);
      const remaining = picks.filter(p => p.pickId !== target.pickId);
      setPicks(remaining);
      setMapNodes(curr => curr.filter(n => !(n.role === 'pick' && n.nodeId === target.pickId)));
      setSelectedId(remaining.find(p => p.pickId === nextId)?.pickId ?? remaining[0]?.pickId ?? null);
      if (remaining.length <= 2) {
        void load(filter);
      }
    } catch (e) {
      setError(errText(e, 'Could not dismiss that recommendation.'));
    } finally {
      setBusyAction(false);
    }
  };

  const handlePullFresh = async () => {
    if (pulling) return;
    const topTheme = dna[0]?.theme ?? 'Science Fiction';
    const targetKind = filter === 'all' ? 'movie' : filter;
    setLoaderKind('long');
    setPulling(true);
    setError(null);
    try {
      await refillDiscoverCatalog(targetKind, topTheme);
      await load(filter, 'long');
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

  const isLoadingView = loading || holdLoader;
  const showLongLoader = pulling || (isLoadingView && loaderKind === 'long');
  const showQuickSkeleton = !showLongLoader && isLoadingView && loaderKind === 'quick' && activeView === 'constellation';
  const showSky = activeView === 'constellation' || showLongLoader || showQuickSkeleton;

  return (
    <div className="flex h-full min-h-0 flex-col bg-ground">

      <div className="shrink-0 pt-3.5">
        <MainTopNav active="discover" className="mx-auto w-fit rounded-[10px] bg-white/[0.035] p-1" />
      </div>

      {/* Header bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4 border-b border-white/10 px-8 py-4.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-4">
            <h1 className="text-title font-extrabold tracking-tight">Discover</h1>
            <div
              role="group"
              aria-label="Discover view"
              className="flex items-center gap-[3px] rounded-[8px] bg-[#1A1517] p-[3px]"
            >
              <button
                type="button"
                aria-pressed={discoverTab === 'map'}
                onClick={() => switchDiscoverTab('map')}
                className={`flex h-[30px] cursor-pointer items-center gap-[7px] rounded-[6px] px-3.5 text-[13px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-coral ${
                  discoverTab === 'map'
                    ? 'bg-[#2E2729] text-white'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <circle cx="8" cy="8" r="2" />
                  <circle cx="3" cy="3" r="1.3" />
                  <circle cx="13" cy="4" r="1.3" />
                  <circle cx="12" cy="13" r="1.3" />
                  <path d="M6.6 6.6 4 4M9.5 7l2.6-2M9.4 9.4l1.8 2.6" />
                </svg>
                Map
              </button>
              <button
                type="button"
                aria-pressed={discoverTab === 'tv'}
                onClick={() => switchDiscoverTab('tv')}
                className={`flex h-[30px] cursor-pointer items-center gap-[7px] rounded-[6px] px-3.5 text-[13px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-coral ${
                  discoverTab === 'tv'
                    ? 'bg-[#2E2729] text-white'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                  <rect x="1.5" y="4.5" width="13" height="9" rx="2" />
                  <path d="M5.5 1.5 8 4.5l2.5-3" />
                </svg>
                Taste TV
              </button>
            </div>
            {discoverTab === 'map' && (
              <span className="text-meta text-white/55">
                {picks.length
                  ? `${picks.length} cross-media thread${picks.length === 1 ? '' : 's'} from your shelves`
                  : 'Cross-media taste map'}
              </span>
            )}
          </div>
          {discoverTab === 'map' && dna.length > 0 && (
            <p className="mt-1 truncate text-micro text-white/55">
              Taste DNA:{' '}
              {dna.map((d, i) => (
                <span key={d.theme} className="text-white/80">
                  {i > 0 ? ' · ' : ''}
                  {d.theme}
                </span>
              ))}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4">
          {discoverTab === 'map' && isDevView && (
            <div className="flex items-center rounded-control border border-white/14 bg-panel p-0.5">
              {([
                ['constellation', 'Constellation'],
                ['map', '2D Taste Map']
              ] as const).map(([mode, text]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={activeView === mode}
                  onClick={() => setView(mode)}
                  className={`cursor-pointer rounded-control px-3 py-1 text-micro font-bold transition-colors ${
                    activeView === mode ? 'bg-white/12 text-white' : 'text-white/55 hover:text-white'
                  }`}
                >
                  {text}
                </button>
              ))}
            </div>
          )}

          {discoverTab === 'map' && (
            <div className="flex items-center gap-2">
              {FILTERS.map(f => {
                const on = filter === f.value;
                return (
                  <button
                    key={f.value}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setFilter(f.value)}
                    style={activeEdge(on)}
                    className={`${PILL} flex items-center gap-2 ${on ? 'bg-white/12 text-white' : ''}`}
                  >
                    {f.dot && (
                      <span
                        aria-hidden
                        className="h-2 w-2 rounded-full"
                        style={{ background: f.dot }}
                      />
                    )}
                    {f.label}
                  </button>
                );
              })}
            </div>
          )}

          {discoverTab === 'map' && isDevView && (
            <button
              type="button"
              disabled={exportingReport}
              onClick={() => void handleExportReport()}
              className={`${QUIET} !h-8 px-3 text-micro`}
            >
              {exportingReport ? 'Exporting…' : exportNotice ?? 'Copy ML report'}
            </button>
          )}

          {isDev && (
            <button
              type="button"
              onClick={() => setUserViewPreview(!userView)}
              className={`${QUIET} !h-8 px-3 text-micro`}
            >
              {userView ? 'Dev view' : 'Preview as user'}
            </button>
          )}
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
      <>
      {error && (
        <div className="mx-8 mt-4 rounded-card border border-coral-soft/40 bg-coral-soft/10 px-4 py-2.5 text-meta text-coral-soft">
          {error}
        </div>
      )}

      {/* Main split: constellation graph left, inspector right */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <main
          ref={mainRef}
          aria-busy={showQuickSkeleton ? true : undefined}
          className="relative flex min-w-0 flex-1 flex-col"
        >
          {showSky && (
            <NightSky
              width={skySize.w}
              height={skySize.h}
              showConstellations={!showLongLoader && !showQuickSkeleton && picks.length > 0}
              paused={discoverTab !== 'map' || (activeView !== 'constellation' && !showLongLoader && !showQuickSkeleton)}
            />
          )}
          {showLongLoader ? (
            <ConstellationLoading
              width={skySize.w}
              height={skySize.h}
              ratingCount={ratingCount}
              seedKinds={seedKinds}
            />
          ) : showQuickSkeleton ? (
            <ConstellationQuickSkeleton
              width={skySize.w}
              height={skySize.h}
              previousPicks={picks}
              nextFilter={filter}
              seedKinds={seedKinds}
            />
          ) : picks.length === 0 && ratingCount !== null && ratingCount < DISCOVER_AT ? (
            <div className="flex flex-1 items-center justify-center p-10">
              <div className={`${DASHED} max-w-md space-y-4`}>
                <p className="text-section font-bold text-white/85">Discover unlocks soon</p>
                <p className="text-meta leading-relaxed text-white/60">
                  Rate or log {DISCOVER_AT - ratingCount} more {DISCOVER_AT - ratingCount === 1 ? 'title' : 'titles'} to unlock Discover threads.
                </p>
                <div className="flex items-center justify-center gap-3 pt-1">
                  <button type="button" onClick={() => openAdd()} className={CORAL}>
                    Log a title
                  </button>
                  <button type="button" onClick={() => navigate('/home')} className={QUIET}>
                    Back home
                  </button>
                </div>
              </div>
            </div>
          ) : picks.length === 0 ? (
            <div className="flex flex-1 items-center justify-center p-10">
              <div className={`${DASHED} max-w-md space-y-4`}>
                <p className="text-section font-bold text-white/85">No threads ready for this filter yet</p>
                <p className="text-meta leading-relaxed text-white/60">
                  Rate a couple of titles 3 stars or higher (or mark favourites) so we can trace
                  themes between your games, movies, and books.
                </p>
                <div className="flex items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={pulling}
                    onClick={handlePullFresh}
                    className={GHOST}
                  >
                    {pulling ? 'Pulling titles…' : 'Fetch more titles'}
                  </button>
                  <button type="button" onClick={() => navigate('/home')} className={QUIET}>
                    Back home
                  </button>
                </div>
              </div>
            </div>
          ) : activeView === 'map' ? (
            mapNodes.length > 0 ? (
              <LatentMapCanvas
                nodes={mapNodes}
                selectedPickId={selected?.pickId ?? null}
                onSelectPick={id => setSelectedId(id)}
                onOpenItem={openMedia}
              />
            ) : (
              <div className="flex flex-1 items-center justify-center p-10">
                <div className={`${DASHED} max-w-md space-y-3`}>
                  <p className="text-section font-bold text-white/85">2D Taste Map unavailable</p>
                  <p className="text-meta leading-relaxed text-white/60">
                    {mapError ?? 'No latent vectors were returned for your logged titles and picks yet.'}
                  </p>
                </div>
              </div>
            )
          ) : (
            <ConstellationCanvas
              picks={picks}
              selectedPickId={selected?.pickId ?? null}
              revealKey={revealKey}
              onSelectPick={id => setSelectedId(id)}
              onOpenSeed={openMedia}
              onOpenPick={p => openMedia(p.pickType, p.pickId)}
              paused={discoverTab !== 'map' || activeView !== 'constellation'}
            />
          )}
        </main>

        {/* Pick inspector card */}
                <aside className="flex w-[360px] lg:w-[400px] shrink-0 flex-col justify-between border-l border-white/10 bg-panel p-5 lg:p-6 pb-24 overflow-y-auto">
                      {selected ? (
                        <div className="space-y-4">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 text-micro font-bold uppercase tracking-wider text-white/70">
                              <span className="h-2.5 w-2.5 rounded-full" style={{ background: MEDIUM_HEX[selected.pickType] }} />
                              {MEDIUM_NAME[selected.pickType]}
                              {selected.pickYear ? ` · ${selected.pickYear}` : ''}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button type="button" onClick={() => stepPick(-1)} aria-label="Previous recommendation" className={ICON}>
                                <ChevronLeft size={16} />
                              </button>
                              <span className="min-w-9 text-center text-micro tabular-nums text-white/55">
                                {selectedIndex >= 0 ? selectedIndex + 1 : 1}/{picks.length}
                              </span>
                              <button type="button" onClick={() => stepPick(1)} aria-label="Next recommendation" className={ICON}>
                                <ChevronRight size={16} />
                              </button>
                            </div>
                          </div>

                          <div className="flex flex-col gap-3.5">
                            <Link
                              to={mediaDetailPath(selected.pickType, selected.pickId)}
                              state={mediaLinkState}
                              className="self-start shrink-0 overflow-hidden rounded-card border border-white/12 transition-colors hover:border-coral"
                            >
                              <Cover src={selected.pickCover} alt={selected.pickTitle} className="h-56 w-[150px]" />
                            </Link>
                            <div className="flex flex-col gap-3">
                              <Link
                                to={mediaDetailPath(selected.pickType, selected.pickId)}
                                state={mediaLinkState}
                                title={selected.pickTitle}
                                className="line-clamp-3 text-section font-extrabold leading-tight text-white transition-colors hover:text-coral"
                              >
                                {selected.pickTitle}
                              </Link>
                              <div>
                                <div className="flex items-baseline justify-between text-micro">
                                  <span className="font-bold text-mint">{selected.match}% match</span>
                                  {selected.pickRating !== null && (
                                    <span className="text-white/55">Score {Math.round(selected.pickRating)}</span>
                                  )}
                                </div>
                                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/12">
                                  <div
                                    className="h-full rounded-full bg-mint transition-[width] duration-300"
                                    style={{ width: `${Math.min(100, Math.max(8, selected.match))}%` }}
                                  />
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Provenance bridge with seed cover */}
                          <div className="border-t border-white/10 pt-4 space-y-3">
                            <div className="flex items-center gap-3">
                              <Link
                                to={mediaDetailPath(selected.seedType, selected.seedId)}
                                state={mediaLinkState}
                                className="shrink-0 overflow-hidden rounded-control border border-white/12 hover:border-coral"
                              >
                                <Cover src={selected.seedCover} alt={selected.seedTitle} className="h-12 w-8" />
                              </Link>
                              <div className="min-w-0 flex-1">
                                <p className="text-micro text-white/60">Matched because you rated</p>
                                <p className="truncate text-meta font-bold text-white">
                                  <Link
                                    to={mediaDetailPath(selected.seedType, selected.seedId)}
                                    state={mediaLinkState}
                                    className="hover:text-coral"
                                  >
                                    {selected.seedTitle}
                                  </Link>
                                  {selected.seedRating > 0 && (
                                    <span className="ml-1.5 font-semibold text-gold">★ {selected.seedRating.toFixed(1)}</span>
                                  )}
                                </p>
                              </div>
                            </div>
                            <p className="text-meta font-semibold text-white/90">{selected.reason}</p>
                            {selected.sharedThemes.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {selected.sharedThemes.map(t => (
                                  <span
                                    key={t}
                                    className="rounded-control border border-white/12 bg-ground px-2 py-0.5 text-micro font-semibold text-white/75"
                                  >
                                    {t}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Friendly Theme Overlap Comparison */}
                          {themeCompare.length > 0 && (
                            <div className="border-t border-white/10 pt-4 space-y-2">
                              <div className="flex items-baseline justify-between text-micro">
                                <span className="font-bold text-white/80">How the themes overlap</span>
                                <span className="text-white/55">
                                  <span className="text-white/70">■ {selected.seedTitle.split(':')[0].slice(0, 12)}</span> ·{' '}
                                  <span className="text-white/90">■ Pick</span>
                                </span>
                              </div>
                              {themeCompare.slice(0, 4).map(row => (
                                <div key={row.name} className="space-y-1">
                                  <div className="flex justify-between text-micro text-white/75">
                                    <span className="truncate pr-2">{row.name}</span>
                                    <span className="shrink-0 tabular-nums text-white/55">{Math.round(row.pick * 100)}%</span>
                                  </div>
                                  <div className="grid grid-cols-2 gap-1 h-1">
                                    <div className="overflow-hidden rounded-full bg-white/8">
                                      <div className="h-full bg-white/55" style={{ width: `${Math.min(100, Math.round(row.seed * 100))}%` }} />
                                    </div>
                                    <div className="overflow-hidden rounded-full bg-white/8">
                                      <div className="h-full bg-white/85" style={{ width: `${Math.min(100, Math.round(row.pick * 100))}%` }} />
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Actions */}
        <div className="space-y-2.5">
        <div className="flex gap-2">
        <div className="min-w-0 flex-1">
                            {shelvedIds.has(selected.pickId) ? (
                              <div className="flex h-9 items-center justify-center gap-2 rounded-control border border-mint/40 bg-mint/10 px-4 text-meta font-bold text-mint">
                                <Check size={15} />
                                Added to {statusLabel(STATUS.notStarted, selected.pickType)}
                              </div>
                            ) : (
                              <button type="button" disabled={busyAction} onClick={handleAddToShelf} className={`${CORAL} w-full`}>
                                + {statusLabel(STATUS.notStarted, selected.pickType)}
                              </button>
                            )}
        </div>
        <button type="button" disabled={busyAction} onClick={handleDismiss} aria-label="Not for me" title="Not for me" className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-control border border-white/14 text-white/80 transition-colors hover:border-white/35 hover:text-white focus-visible:outline-2 focus-visible:outline-coral"><Close size={15} /></button>
        <button type="button" onClick={() => switchDiscoverTab('tv', selected.pickId, selected.pickTitle)} aria-label="Tune Taste TV from this" title="Tune Taste TV from this" className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-control border border-white/14 text-white/80 transition-colors hover:border-white/35 hover:text-white focus-visible:outline-2 focus-visible:outline-coral"><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><rect x="1.5" y="4.5" width="13" height="9" rx="2" /><path d="M5.5 1.5 8 4.5l2.5-3" /></svg></button>
        </div>
        <Link to={mediaDetailPath(selected.pickType, selected.pickId)} state={mediaLinkState} className="block text-center text-micro font-bold text-white/65 transition-colors hover:text-white">Open details →</Link>
        </div>

                          {isDevView && (
                            <div className="border-t border-white/10 pt-4 space-y-3">
                              <p className="text-micro font-bold uppercase tracking-wider text-white/60">
                                Why this matched (ML breakdown)
                              </p>
                              <div className="space-y-1.5 text-micro">
                                {(selected.neuralScore > 0
                                  ? [
                                      ['384D Neural plot match (36%)', selected.neuralScore, 'bg-mint'],
                                      ['Theme IDF cosine (34%)', selected.themeScore, 'bg-coral'],
                                      ['64D Joint LSA (16%)', selected.svdScore, 'bg-white/70'],
                                      ['Taste DNA align (14%)', selected.tasteScore, 'bg-white/45']
                                    ]
                                  : [
                                      ['Theme IDF cosine (54%)', selected.themeScore, 'bg-coral'],
                                      ['64D Joint LSA (24%)', selected.svdScore, 'bg-white/70'],
                                      ['Taste DNA align (22%)', selected.tasteScore, 'bg-white/45']
                                    ]
                                ).map(([lbl, val, cls]) => (
                                  <div key={String(lbl)} className="space-y-1">
                                    <div className="flex justify-between text-white/75">
                                      <span>{lbl}</span>
                                      <span className="tabular-nums font-bold">{Math.round(Number(val) * 100)}%</span>
                                    </div>
                                    <div className="h-1 overflow-hidden rounded-full bg-white/10">
                                      <div
                                        className={`h-full rounded-full ${cls}`}
                                        style={{ width: `${Math.min(100, Math.round(Number(val) * 100))}%` }}
                                      />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2 text-meta text-white/55">
                          <p className="font-bold text-white/80">Select any thread</p>
                          <p>Click any outer title on the map to see why it matched.</p>
                        </div>
                      )}

                      <div className="mt-5 border-t border-white/10 pt-3.5 space-y-2 text-micro text-white/55">
                        {isDevView && (
                          <p>
                            Powered by 384D gte-small pgvector + 84-theme Plot/Feel Ridge, 64D LSA &amp; 32D CF.
                          </p>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            disabled={pulling}
                            onClick={handlePullFresh}
                            className="text-left font-semibold text-white/70 transition-colors hover:text-coral"
                          >
                            {pulling ? 'Checking catalogs…' : 'Check catalogs for fresh matches'}
                          </button>
                          <button
                            type="button"
                            onClick={() => switchDiscoverTab('tv')}
                            className="shrink-0 font-semibold text-white/75 hover:text-white"
                          >
                            Taste TV →
                          </button>
                        </div>
                      </div>
                    </aside>
      </div>
      </>
      )}
    </div>
  );
}
