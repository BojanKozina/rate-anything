import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { openAdd } from '@/app/layout/LiquidAdd';
import { useReducedMotion } from '@/components/motion';
import { fetchTasteTvPool } from '@/features/discover/api';
import type { TasteTvPool } from '@/features/discover/tasteTv';
import {
  clampKnob,
  defaultSlots,
  flatCoverBg,
  knobAngle,
  knobWord,
  rankTasteTvPool,
  selectBalancedSeeds
} from '@/features/discover/tasteTv';
import type { WidgetProps } from './widgets';

const PORTABLE_TICKS = Array.from({ length: 11 }, (_, j) => {
  const tv = j * 10;
  const a = ((knobAngle(tv) - 90) * Math.PI) / 180;
  const r1 = 20;
  const r2 = j % 5 === 0 ? 25 : 23;
  return {
    tv,
    x1: (Math.cos(a) * r1).toFixed(1),
    y1: (Math.sin(a) * r1).toFixed(1),
    x2: (Math.cos(a) * r2).toFixed(1),
    y2: (Math.sin(a) * r2).toFixed(1)
  };
});

const KIND_HEX = { game: '#5B9BFF', movie: '#FF8A3D', book: '#B57BFF' } as const;
const KIND_LABEL = { game: 'Game', movie: 'Film', book: 'Book' } as const;

const SCAN_BG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='2' height='3'%3E%3Crect width='2' height='1' fill='rgba(0,0,0,0.24)'/%3E%3C/svg%3E\")";
const STATIC_BG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='6' height='6'%3E%3Crect width='6' height='2' fill='rgba(255,255,255,0.14)'/%3E%3Crect y='2' width='6' height='1' fill='rgba(0,0,0,0.32)'/%3E%3Crect y='4' width='6' height='2' fill='rgba(255,255,255,0.06)'/%3E%3C/svg%3E\")";

export type TvPortProps = WidgetProps & {
  savedSeed?: number;
  savedDials?: number[];
  onTvState?: (patch: { seed: number; dials: number[] }) => void;
};

export function TasteTvPortable({ ctx, savedSeed, savedDials, onTvState }: TvPortProps) {
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const seeds = useMemo(() => selectBalancedSeeds(ctx.items, 8), [ctx.items]);
  const [seedIdx, setSeedIdx] = useState(0);
  const resolvedSeedIdx = useMemo(() => {
    if (!seeds.length) return 0;
    if (savedSeed != null) {
      const found = seeds.findIndex(s => s.id === savedSeed);
      if (found >= 0) return found;
    }
    return seedIdx % seeds.length;
  }, [seeds, savedSeed, seedIdx]);

  const activeSeed = seeds[resolvedSeedIdx] ?? null;
  const [pool, setPool] = useState<TasteTvPool | null>(null);
  const [loading, setLoading] = useState(false);
  const [channel, setChannel] = useState(0);
  const [flipCount, setFlipCount] = useState(0);
  const [draggingSlot, setDraggingSlot] = useState<number | null>(null);
  const [dialsBySeed, setDialsBySeed] = useState<Record<number, number[]>>(() =>
    savedSeed != null && savedDials?.length === 4 ? { [savedSeed]: savedDials } : {}
  );
  const dragRef = useRef<{
    slot: number;
    cx: number;
    cy: number;
    ang: number;
    v: number;
    topBefore: number | null;
  } | null>(null);

  useEffect(() => {
    if (!activeSeed) {
      setPool(null);
      return;
    }
    let alive = true;
    setLoading(true);
    void fetchTasteTvPool(activeSeed.id, 18)
      .then(data => {
        if (!alive) return;
        setPool(data);
      })
      .catch(() => {
        if (alive) setPool(null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [activeSeed?.id]);

  const dims = pool?.seed.dims ?? [];
  const slots = useMemo(() => defaultSlots(dims), [dims]);
  const dials4 = useMemo(() => {
    if (!activeSeed || !slots.length) return [50, 50, 50, 50];
    const cached = dialsBySeed[activeSeed.id];
    if (cached && cached.length === 4) return cached;
    if (savedSeed === activeSeed.id && savedDials?.length === 4) return savedDials;
    return [0, 1, 2, 3].map(s => dims[slots[s] ?? s]?.start ?? 50);
  }, [activeSeed, slots, dialsBySeed, savedSeed, savedDials, dims]);

  const fullVals = useMemo(() => {
    if (!dims.length) return [];
    const out = dims.map(d => d.start);
    slots.forEach((dimIdx, slotIdx) => {
      if (dials4[slotIdx] != null) out[dimIdx] = dials4[slotIdx]!;
    });
    return out;
  }, [dims, slots, dials4]);

  const ranked = useMemo(() => {
    if (!pool || !dims.length) return [];
    return rankTasteTvPool(pool.candidates, fullVals, 'all', slots);
  }, [pool, dims.length, fullVals, slots]);

  const top = ranked.length ? ranked[channel % ranked.length]! : null;

  const commitSlot = useCallback(
    (slot: number, raw: number, quiet: boolean) => {
      if (!activeSeed || !pool) return;
      const c = clampKnob(raw);
      if (dials4[slot] === c) return;
      const beforeTop = quiet ? null : (ranked[0]?.id ?? null);
      const next4 = [...dials4];
      next4[slot] = c;
      setDialsBySeed(prev => ({ ...prev, [activeSeed.id]: next4 }));
      setChannel(0);
      if (!quiet) {
        onTvState?.({ seed: activeSeed.id, dials: next4 });
        const nextVals = [...fullVals];
        const targetDim = slots[slot];
        if (targetDim != null) nextVals[targetDim] = c;
        const afterTop = rankTasteTvPool(pool.candidates, nextVals, 'all', slots)[0]?.id ?? null;
        if (beforeTop !== afterTop) setFlipCount(f => f + 1);
      }
    },
    [activeSeed, pool, dials4, ranked, onTvState, fullVals, slots]
  );

  const cycleSeed = () => {
    if (seeds.length <= 1) return;
    const nextIdx = (resolvedSeedIdx + 1) % seeds.length;
    const nextSeed = seeds[nextIdx];
    setSeedIdx(nextIdx);
    setChannel(0);
    setFlipCount(f => f + 1);
    if (nextSeed) {
      const next4 = dialsBySeed[nextSeed.id];
      if (next4) onTvState?.({ seed: nextSeed.id, dials: next4 });
      else onTvState?.({ seed: nextSeed.id, dials: [80, 60, 65, 60] });
    }
  };

  const empty = seeds.length === 0;
  const staticStyle =
    !reduced && flipCount
      ? {
          animation: `${flipCount % 2 ? 'tvPortStatic' : 'tvPortStatic2'} 0.34s cubic-bezier(0.22, 1, 0.36, 1) both`,
          backgroundImage: STATIC_BG
        }
      : { opacity: empty ? 0.16 : 0, backgroundImage: STATIC_BG };

  return (
    <section className="flex h-full w-full flex-col p-4" aria-label="Taste TV — Portable">
      <div className="flex min-h-0 flex-1 flex-col gap-[9px] rounded-[20px] bg-[#D9D2C3] px-3 pt-3 pb-2.5">
            {/* Top faceplate: wordmark + speaker vents + power LED */}
            <div className="flex items-center justify-between px-1">
              <span className="font-mono text-[9px] font-extrabold tracking-[0.22em] text-[#6E665B]">
                TASTE TV · PORTABLE
              </span>
              <span className="flex items-center gap-2" aria-hidden="true">
                <span className="flex gap-[3px]">
                  {Array.from({ length: 5 }, (_, idx) => (
                    <i key={idx} className="block h-[10px] w-[3px] rounded-[2px] bg-black/38" />
                  ))}
                </span>
                <span className="h-[7px] w-[7px] rounded-full bg-mint shadow-[0_0_0_2px_rgba(123,220,160,0.18)]" />
              </span>
            </div>

            {/* CRT screen bezel */}
            <div className="relative flex min-h-0 flex-1 rounded-[14px] bg-[#2B2826] p-[9px]">
              <div
                role={empty ? undefined : 'button'}
                tabIndex={empty ? undefined : 0}
                aria-label={empty ? undefined : `Open Taste TV tuned from ${activeSeed?.title ?? 'this title'}`}
                title={empty ? undefined : 'Open the full Taste TV'}
                onClick={() => {
                  if (!activeSeed) return;
                  navigate(`/discover?view=tv&seed=${activeSeed.id}`, {
                    state: { tvDials: dials4, tuneSeedTitle: activeSeed.title }
                  });
                }}
                onKeyDown={e => {
                  if (!activeSeed) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate(`/discover?view=tv&seed=${activeSeed.id}`, {
                      state: { tvDials: dials4, tuneSeedTitle: activeSeed.title }
                    });
                  }
                }}
                className={`no-drag relative flex flex-1 overflow-hidden rounded-[18px/14px] bg-[#0B0A0C] text-left focus-visible:outline-2 focus-visible:outline-coral ${
                  empty ? '' : 'cursor-pointer'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-10 rounded-[inherit] shadow-[inset_0_0_40px_rgba(0,0,0,0.75)]"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-10"
                  style={{ backgroundImage: SCAN_BG }}
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-5 z-20"
                  style={staticStyle}
                />

                {empty ? (
                  <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-1 px-4 text-center">
                    <b className="font-mono text-[13px] font-extrabold tracking-[0.16em] text-white">
                      NO SIGNAL
                    </b>
                    <span className="text-[12px] text-white/65">Rate something to tune in.</span>
                  </div>
                ) : loading && !top ? (
                  <div className="relative z-10 flex flex-1 items-center justify-center text-[12px] font-bold text-white/55">
                    Warming tube…
                  </div>
                ) : top ? (
                  <div className="relative z-10 flex min-w-0 flex-1 items-center gap-3.5 px-3.5 py-3">
                    <span
                      className="relative h-[105px] w-[70px] shrink-0 overflow-hidden rounded-[4px]"
                      style={{ backgroundColor: flatCoverBg(top.title, top.kind) }}
                    >
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 top-0 h-[3px]"
                        style={{ background: KIND_HEX[top.kind] }}
                      />
                      {top.cover && (
                        <img
                          src={top.cover}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      )}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="truncate text-[11px] font-bold text-white/60">
                        {KIND_LABEL[top.kind]}
                        {top.year ? ` · ${top.year}` : ''}
                      </span>
                      <span className="line-clamp-2 text-[16px] font-extrabold leading-[1.12] text-white">
                        {top.title}
                      </span>
                      <span className="text-[19px] font-extrabold tabular-nums text-mint">
                        {top.matchPct}%
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-1 px-4 text-center">
                    <b className="font-mono text-[12px] font-extrabold tracking-[0.14em] text-white/80">
                      NO SIGNAL
                    </b>
                    <span className="text-[11.5px] text-white/60">Turn a dial to retune.</span>
                  </div>
                )}
              </div>
            </div>

            {/* 4 Rotary Dials with full Taste TV cap outline, collar & weighted ticks */}
            <div className={`no-drag flex items-end justify-between px-1 ${empty ? 'pointer-events-none opacity-45' : ''}`}>
              {[0, 1, 2, 3].map(slotIdx => {
                const dimIdx = slots[slotIdx];
                const dim = dimIdx != null ? dims[dimIdx] : null;
                const val = dials4[slotIdx] ?? 50;
                const word = knobWord(val);
                const dragging = draggingSlot === slotIdx;
                const label = dim?.name ?? `Dial ${slotIdx + 1}`;
                return (
                  <div key={slotIdx} className="flex w-[74px] flex-col items-center gap-[3px]">
                    <span
                      title={label}
                      className="max-w-[74px] truncate text-center text-[9px] font-extrabold tracking-[0.05em] text-[#5B544A]"
                    >
                      {label.toUpperCase()}
                    </span>
                    <div
                      className="no-drag tvp-kw"
                      style={{ cursor: dragging ? 'grabbing' : 'grab' }}
                      role="slider"
                      tabIndex={empty ? -1 : 0}
                      aria-disabled={empty || undefined}
                      aria-label={label}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={val}
                      aria-valuetext={word}
                      data-drag={dragging ? 'true' : 'false'}
                      onPointerDown={e => {
                        if (empty || (e.button && e.button !== 0)) return;
                        const el = e.currentTarget;
                        try {
                          el.setPointerCapture(e.pointerId);
                        } catch {}
                        el.focus();
                        const r = el.getBoundingClientRect();
                        const cx = r.left + r.width / 2;
                        const cy = r.top + r.height / 2;
                        dragRef.current = {
                          slot: slotIdx,
                          cx,
                          cy,
                          ang: (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI,
                          v: val,
                          topBefore: ranked[0]?.id ?? null
                        };
                        setDraggingSlot(slotIdx);
                      }}
                      onPointerMove={e => {
                        const d = dragRef.current;
                        if (!d || d.slot !== slotIdx) return;
                        const dx = e.clientX - d.cx;
                        const dy = e.clientY - d.cy;
                        if (dx * dx + dy * dy < 36) return;
                        const a = (Math.atan2(dy, dx) * 180) / Math.PI;
                        let delta = a - d.ang;
                        if (delta > 180) delta -= 360;
                        if (delta < -180) delta += 360;
                        d.ang = a;
                        d.v = Math.max(0, Math.min(100, d.v + delta / 2.7));
                        commitSlot(slotIdx, d.v, true);
                      }}
                      onPointerUp={() => {
                        const d = dragRef.current;
                        if (!d || d.slot !== slotIdx) return;
                        dragRef.current = null;
                        setDraggingSlot(null);
                        const nextVal = clampKnob(d.v);
                        if (activeSeed) {
                          const next4 = [...dials4];
                          next4[slotIdx] = nextVal;
                          onTvState?.({ seed: activeSeed.id, dials: next4 });
                        }
                        if (ranked[0]?.id !== d.topBefore) setFlipCount(f => f + 1);
                      }}
                      onPointerCancel={() => {
                        dragRef.current = null;
                        setDraggingSlot(null);
                      }}
                      onWheel={e => {
                        if (empty) return;
                        e.preventDefault();
                        commitSlot(slotIdx, val - Math.sign(e.deltaY) * 5, false);
                      }}
                      onKeyDown={e => {
                        if (empty) return;
                        const step = { ArrowUp: 5, ArrowRight: 5, ArrowDown: -5, ArrowLeft: -5 }[e.key];
                        if (step !== undefined) {
                          e.preventDefault();
                          commitSlot(slotIdx, val + step, false);
                        }
                      }}
                      onDoubleClick={() => {
                        if (empty || !dim) return;
                        commitSlot(slotIdx, dim.start, false);
                      }}
                    >
                      <svg viewBox="-26 -26 52 52" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
                        {PORTABLE_TICKS.map(tk => (
                          <line
                            key={tk.tv}
                            x1={tk.x1}
                            y1={tk.y1}
                            x2={tk.x2}
                            y2={tk.y2}
                            stroke={tk.tv <= val ? '#FF7171' : 'rgba(128,120,110,0.55)'}
                            strokeWidth={tk.tv % 50 === 0 ? '1.8' : '1.2'}
                            strokeLinecap="round"
                          />
                        ))}
                      </svg>
                      <span
                        className="tvp-cap"
                        style={{
                          transform: `rotate(${knobAngle(val).toFixed(1)}deg)`,
                          transition:
                            dragging || reduced
                              ? 'transform 60ms linear'
                              : 'transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)'
                        }}
                      >
                        <i />
                        <b />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Channel display + NEXT */}
            <div className="no-drag flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={empty || seeds.length <= 1}
                onClick={cycleSeed}
                aria-label={
                  activeSeed
                    ? `Tuned from ${activeSeed.title}. Click to tune from the next title`
                    : 'No seed rated yet'
                }
                className="no-drag flex h-6 min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-[5px] bg-[#2B2826] px-2 font-mono text-[10px] font-bold tracking-[0.06em] text-[#FF9A9A] disabled:cursor-default disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-coral"
              >
                <span className="shrink-0">
                  {`CH ${String(ranked.length ? (channel % ranked.length) + 1 : 0).padStart(2, '0')}`}
                </span>
                <span className="min-w-0 truncate">
                  {activeSeed ? activeSeed.title.toUpperCase() : 'NO SEED'}
                </span>
              </button>
              {empty ? (
                <button
                  type="button"
                  onClick={() => openAdd()}
                  className="no-drag h-6 shrink-0 cursor-pointer rounded-[5px] bg-coral px-[9px] text-[11px] font-extrabold text-[#1A1012] transition-colors hover:bg-coral-hover focus-visible:outline-2 focus-visible:outline-white"
                >
                  Rate something
                </button>
              ) : (
                <button
                  type="button"
                  disabled={ranked.length <= 1}
                  onClick={() => {
                    setChannel(c => c + 1);
                    setFlipCount(f => f + 1);
                  }}
                  className="no-drag h-6 shrink-0 cursor-pointer rounded-[5px] bg-coral px-[9px] text-[11px] font-extrabold text-[#1A1012] transition-colors hover:bg-coral-hover disabled:cursor-default disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-white"
                >
                  NEXT ›
                </button>
              )}
            </div>
      </div>
    </section>
  );
}
