import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { openAdd } from '@/app/layout/openAdd';
import { Cover } from '@/components/controls';
import { useReducedMotion } from '@/components/motion';
import { burst, lock } from '@/components/static';
import { fetchTasteTvPool } from '@/features/discover/api';
import type { TasteTvPool } from '@/features/discover/tasteTv';
import {
  clampKnob,
  defaultSlots,
  knobAngle,
  knobWord,
  rankTasteTvPool,
  selectBalancedSeeds
} from '@/features/discover/tasteTv';
import { SMALL } from './shell';
import type { Patch } from './layout';
import type { WidgetProps } from './widgets';
import { titled } from '@/features/library/menuTag';

/** The eleven marks round a dial, every fifth one longer. */
const TICKS = Array.from({ length: 11 }, (_, j) => {
  const a = ((-225 + j * 27) * Math.PI) / 180;
  const r = j % 5 ? 26 : 28;
  return { at: j * 10, x1: Math.cos(a) * 22.5, y1: Math.sin(a) * 22.5, x2: Math.cos(a) * r, y2: Math.sin(a) * r };
});

const KIND_LABEL = { game: 'Game', movie: 'Movie', book: 'Book' } as const;
const KEY = 'no-drag h-8 shrink-0 cursor-pointer rounded-control bg-coral px-[13px] text-[13px] font-bold text-ink-inverse transition-colors hover:bg-coral-hover disabled:cursor-default disabled:opacity-45';

export type TvPortProps = WidgetProps & {
  savedSeed?: number;
  savedDials?: number[];
  /** The chosen add-on, for the widget that shows one. */
  addon?: string;
  onPatch?: (patch: Patch) => void;
};

export function TasteTvPortable({ ctx, savedSeed, savedDials, onPatch }: TvPortProps) {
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
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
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
    setFailed(false);
    void fetchTasteTvPool(activeSeed.id, 18)
      .then(data => {
        if (!alive) return;
        setPool(data);
      })
      .catch(() => {
        if (!alive) return;
        setPool(null);
        setFailed(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [activeSeed?.id, round]);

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
        onPatch?.({ seed: activeSeed.id, dials: next4 });
        const nextVals = [...fullVals];
        const targetDim = slots[slot];
        if (targetDim != null) nextVals[targetDim] = c;
        const afterTop = rankTasteTvPool(pool.candidates, nextVals, 'all', slots)[0]?.id ?? null;
        if (beforeTop !== afterTop) setFlipCount(f => f + 1);
      }
    },
    [activeSeed, pool, dials4, ranked, onPatch, fullVals, slots]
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
      if (next4) onPatch?.({ seed: nextSeed.id, dials: next4 });
      else onPatch?.({ seed: nextSeed.id, dials: [80, 60, 65, 60] });
    }
  };

  const empty = seeds.length === 0;
  const snow = useRef<HTMLCanvasElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reduced) return;
    if (empty) burst(snow.current, 600, 0.22);
    else if (flipCount) {
      burst(snow.current, 380);
      lock(picture.current);
    }
  }, [flipCount, empty, reduced]);

  const open = () =>
    activeSeed &&
    navigate(`/discover?view=tv&seed=${activeSeed.id}`, {
      state: { tvDials: dials4, tuneSeedTitle: activeSeed.title }
    });

  return (
    <section
      className={`flex h-full w-full flex-col ${empty ? 'gap-3.5 px-5.5 py-5' : 'gap-2.5 bg-[#241c19] px-4 py-3.5'}`}
      aria-label={empty ? 'Taste TV, no signal' : 'Taste TV, Portable'}
    >
      {empty ? (
        <>
          <div className="tvp-screen m-[5px] min-h-0 flex-1">
            <canvas ref={snow} width={130} height={80} aria-hidden className="tv-static" />
            <span className="absolute left-3.5 top-3 font-mono text-[13px] font-bold tracking-[0.06em] text-coral">NO SIGNAL</span>
          </div>
          <div className="flex shrink-0 flex-col items-start gap-1.5">
            <b className="text-2xl leading-[1.1] tracking-[-0.025em]">Nothing to tune from yet</b>
            <span className="text-[15px] leading-[1.45] text-ink/68">Give one title 5 stars and the dials set themselves.</span>
            <button type="button" onClick={() => openAdd()} className={`mt-2 ${SMALL}`}>Rate something</button>
          </div>
        </>
      ) : (
        <>
          <button
            type="button"
            onClick={failed ? () => setRound(r => r + 1) : open}
            aria-label={failed ? 'Taste TV couldn’t load. Try again' : `Open Taste TV tuned from ${activeSeed?.title ?? 'this title'}`}
            className="tvp-screen no-drag m-[5px] min-h-0 flex-1 cursor-pointer text-left"
          >
            <div ref={picture} {...(top && titled({ ...top, mediaId: top.id, type: top.kind }))} className="absolute inset-0 flex items-center gap-[18px] px-4 py-3.5">
              {top ? (
                <>
                  <Cover src={top.cover} alt={top.title} className="aspect-3/4 h-full shrink-0 rounded" />
                  <span className="flex min-w-0 flex-col gap-[7px]">
                    <span className="truncate text-[13px] font-bold text-ink/62">
                      {KIND_LABEL[top.kind]}
                      {top.year ? `, ${top.year}` : ''}
                    </span>
                    <span className="line-clamp-3 text-[22px] font-bold leading-[1.1] tracking-[-0.015em]">{top.title}</span>
                    <span className="text-[18px] font-bold tabular-nums text-mint">{top.matchPct}% match</span>
                  </span>
                </>
              ) : (
                <span className="m-auto text-center text-meta font-bold text-ink/62">
                  {loading ? 'Warming up…' : failed ? <>Couldn’t load this. <u>Try again</u></> : 'Nothing on this channel. Turn a dial.'}
                </span>
              )}
            </div>
            <canvas ref={snow} width={130} height={64} aria-hidden className="tv-static" />
          </button>

          <div className="grid shrink-0 grid-cols-4">
            {[0, 1, 2, 3].map(slotIdx => {
              const dimIdx = slots[slotIdx];
              const dim = dimIdx != null ? dims[dimIdx] : null;
              const val = dials4[slotIdx] ?? 50;
              const word = knobWord(val);
              const dragging = draggingSlot === slotIdx;
              const label = dim?.name ?? `Dial ${slotIdx + 1}`;
              return (
                <div key={slotIdx} className="flex min-w-0 flex-col items-center gap-1">
                  <span title={label} className="max-w-full truncate text-[11px] font-bold uppercase tracking-[0.05em] text-white/75">
                    {label}
                  </span>
              <div
                className="no-drag h-[52px] w-[52px] touch-none rounded-full"
                style={{ cursor: dragging ? 'grabbing' : 'grab' }}
                role="slider"
                tabIndex={empty ? -1 : 0}
                aria-disabled={empty || undefined}
                aria-label={label}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={val}
                aria-valuetext={word}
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
                    onPatch?.({ seed: activeSeed.id, dials: next4 });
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
                    <svg viewBox="-29 -29 58 58" className="h-full w-full overflow-visible" aria-hidden="true">
                      {TICKS.map(t => (
                        <line
                          key={t.at}
                          x1={t.x1}
                          y1={t.y1}
                          x2={t.x2}
                          y2={t.y2}
                          stroke={t.at <= val ? '#ff7171' : 'rgba(244,239,234,.2)'}
                          strokeWidth="2"
                          strokeLinecap="round"
                          className="transition-[stroke] duration-150"
                        />
                      ))}
                      <circle r="18" fill="#2e2521" stroke="#1a1411" strokeWidth="4" />
                      <line
                        y1="-7"
                        y2="-15"
                        stroke="#f4efea"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        style={{
                          transform: `rotate(${knobAngle(val).toFixed(1)}deg)`,
                          transition: dragging || reduced ? 'none' : 'transform .5s cubic-bezier(.3,1.5,.5,1)'
                        }}
                      />
                    </svg>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex shrink-0 gap-2 font-mono text-[13px] font-bold tracking-[0.06em]">
            <button
              type="button"
              disabled={seeds.length <= 1}
              onClick={cycleSeed}
              aria-label={`Tuned from ${activeSeed?.title ?? 'nothing'}. Click to tune from the next title`}
              className="no-drag flex h-8 min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 rounded-control bg-[#140f0e] px-[13px] text-white/50 disabled:cursor-default"
            >
              <span className="shrink-0 text-coral">
                {`CH ${String(ranked.length ? (channel % ranked.length) + 1 : 0).padStart(2, '0')}`}
              </span>
              <span className="truncate">{activeSeed?.title.toUpperCase()}</span>
            </button>
            <button
              type="button"
              disabled={ranked.length <= 1}
              onClick={() => {
                setChannel(c => c + 1);
                setFlipCount(f => f + 1);
              }}
              className={KEY}
            >
              NEXT
            </button>
          </div>
        </>
      )}
    </section>
  );
}
