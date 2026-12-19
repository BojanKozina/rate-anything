import { useEffect, useMemo, useRef, useState } from 'react';
import { MEDIUM_HEX } from './api';
import type { ConstellationPick, DiscoverFilter } from './api';
import type { MediaType } from '@/features/library/labels';
import './discoverSky.css';

type StarDef = {
  nx: number;
  ny: number;
  r: number;
  o: number;
  tw: boolean;
  phase: number;
};

// Seeded PRNG so the star field stays identical across visits and loading -> loaded handover.
const STARS: StarDef[] = (() => {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return Array.from({ length: 170 }, () => {
    const r = rnd();
    return {
      nx: rnd(),
      ny: rnd(),
      r: Number((0.4 + r * r * 1.4).toFixed(2)),
      o: Number((0.12 + rnd() * 0.45).toFixed(2)),
      tw: rnd() < 0.3,
      phase: rnd() * Math.PI * 2
    };
  });
})();

const FIGS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [
    [70 / 1080, 80 / 600],
    [120 / 1080, 60 / 600],
    [175 / 1080, 95 / 600],
    [160 / 1080, 150 / 600],
    [225 / 1080, 175 / 600]
  ],
  [
    [880 / 1080, 70 / 600],
    [930 / 1080, 110 / 600],
    [990 / 1080, 95 / 600],
    [1030 / 1080, 140 / 600]
  ],
  [
    [60 / 1080, 470 / 600],
    [110 / 1080, 430 / 600],
    [150 / 1080, 470 / 600],
    [205 / 1080, 450 / 600],
    [240 / 1080, 520 / 600]
  ],
  [
    [860 / 1080, 470 / 600],
    [905 / 1080, 520 / 600],
    [960 / 1080, 505 / 600],
    [1010 / 1080, 545 / 600],
    [985 / 1080, 470 / 600]
  ],
  [
    [420 / 1080, 40 / 600],
    [470 / 1080, 62 / 600],
    [520 / 1080, 48 / 600]
  ]
];

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

// Background tabs/minimised windows should not keep canvas RAF loops alive.
export function useDocHidden() {
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.hidden);
  useEffect(() => {
    const on = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return hidden;
}

export function NightSky({
  width,
  height,
  showConstellations = true,
  paused = false
}: {
  width: number;
  height: number;
  showConstellations?: boolean;
  paused?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hidden = useDocHidden();
  const w = Math.max(1, width);
  const h = Math.max(1, height);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = prefersReducedMotion();
    const still = reduced || paused || hidden;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    let raf = 0;
    let last = -Infinity;
    const t0 = performance.now();

    const draw = (now: number) => {
      // Twinkle is slow; ~20fps is visually identical and a third of the work.
      if (now - last < 50) {
        raf = requestAnimationFrame(draw);
        return;
      }
      last = now;
      const t = reduced ? 0 : (now - t0) / 1000;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      ctx.fillStyle = '#F3ECE6';
      for (const s of STARS) {
        const pulse = s.tw && !reduced ? 0.625 + 0.375 * Math.cos(t * 1.85 + s.phase) : 1;
        ctx.globalAlpha = s.o * pulse;
        ctx.beginPath();
        ctx.arc(s.nx * w, s.ny * h, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (showConstellations) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(243,236,230,0.09)';
        ctx.lineWidth = 1;
        for (const fig of FIGS) {
          ctx.beginPath();
          fig.forEach(([nx, ny], i) => {
            const x = nx * w;
            const y = ny * h;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.stroke();

          ctx.fillStyle = 'rgba(243,236,230,0.4)';
          for (const [nx, ny] of fig) {
            ctx.beginPath();
            ctx.arc(nx * w, ny * h, 1.6, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      ctx.restore();
      if (!still) raf = requestAnimationFrame(draw);
    };

    draw(t0);
    return () => cancelAnimationFrame(raf);
  }, [w, h, showConstellations, paused, hidden]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden="true"
    />
  );
}

const DEFAULT_KINDS: MediaType[] = ['game', 'movie', 'book', 'book', 'game', 'movie'];

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const pop = (x: number) => {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const c = 1.4;
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
};

type RingNode = {
  order: number;
  depth: 1 | 2;
  parentOrder?: number;
  kind: MediaType;
  x: number;
  y: number;
  ph: number;
  bend: number;
  at: number;
  dur: number;
};

/** L1 · Long animated constellation drawing while the catalog loads or refills. */
export function ConstellationLoading({
  width,
  height,
  ratingCount,
  seedKinds
}: {
  width: number;
  height: number;
  ratingCount: number | null;
  seedKinds?: MediaType[];
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const prefersReduced = prefersReducedMotion();
  const hidden = useDocHidden();
  const [stepIdx, setStepIdx] = useState(0);

  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const cx = w * 0.5;
  const cy = h * 0.5;

  const nodes = useMemo<RingNode[]>(() => {
    const kinds = seedKinds?.length ? seedKinds.slice(0, 6) : DEFAULT_KINDS;
    const nSeeds = Math.max(1, kinds.length);
    const radius = Math.min(w, h) * 0.44;
    const rSeed = Math.max(92, radius * 0.48);
    const rPick = Math.max(178, radius * 0.96);

    let sd = 3;
    const r = () => {
      sd = (sd * 16807) % 2147483647;
      return sd / 2147483647;
    };

    const list: RingNode[] = [];
    kinds.forEach((k, si) => {
      const ang = -Math.PI / 2 + (si / nSeeds) * Math.PI * 2;
      const ph = r();
      const bend = (r() < 0.5 ? -1 : 1) * (0.06 + r() * 0.08);
      list.push({
        order: si,
        depth: 1,
        kind: k,
        x: cx + Math.cos(ang) * rSeed,
        y: cy + Math.sin(ang) * rSeed,
        ph,
        bend,
        at: 0.5 + si * 0.32 + r() * 0.12,
        dur: 0.9
      });
    });

    const fanSpread = Math.min(0.68, (Math.PI * 1.4) / nSeeds);
    kinds.forEach((_, si) => {
      const ang = -Math.PI / 2 + (si / nSeeds) * Math.PI * 2;
      for (let j = 0; j < 2; j++) {
        const order = nSeeds + si * 2 + j;
        const pAngle = ang + (j === 0 ? -0.5 : 0.5) * fanSpread;
        const pDist = rPick + (j % 2 === 0 ? 0 : -14);
        const ph = r();
        const bend = (r() < 0.5 ? -1 : 1) * (0.06 + r() * 0.08);
        const pickKind = DEFAULT_KINDS[(si * 2 + j) % DEFAULT_KINDS.length];
        list.push({
          order,
          depth: 2,
          parentOrder: si,
          kind: pickKind,
          x: cx + Math.cos(pAngle) * pDist,
          y: cy + Math.sin(pAngle) * pDist,
          ph,
          bend,
          at: 0.5 + si * 0.32 + 0.75 + 0.35 + j * 0.28 + r() * 0.25 + si * 0.12,
          dur: 1.0 + r() * 0.3
        });
      }
    });

    return list;
  }, [w, h, cx, cy, seedKinds]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    const byOrder = new Map(nodes.map(n => [n.order, n]));
    const P1 = 9.4;
    const t0 = performance.now();
    let lastStep = 0;
    let raf = 0;

    const draw = (now: number) => {
      const T = prefersReduced ? 7 : (now - t0) / 1000;
      const t1 = prefersReduced ? 7 : T % P1;
      const fade = prefersReduced
        ? 1
        : t1 > 8
          ? 1 - ease((t1 - 8) / 1.4)
          : t1 < 0.6
            ? ease(t1 / 0.6)
            : 1;

      const nextStep = prefersReduced ? 0 : t1 < 2.6 || t1 > 8.6 ? 0 : t1 < 5 ? 1 : 2;
      if (nextStep !== lastStep) {
        lastStep = nextStep;
        setStepIdx(nextStep);
      }

      const fl = (n: RingNode, k: number) =>
        prefersReduced ? 0 : Math.sin(T * 0.55 + n.ph * 6.28 + k) * 2.2;
      const at = (n: RingNode): [number, number] => [n.x + fl(n, 0), n.y + fl(n, 1.7)];
      const you: [number, number] = [
        cx + (prefersReduced ? 0 : Math.sin(T * 0.4) * 1.2),
        cy + (prefersReduced ? 0 : Math.cos(T * 0.4) * 1.2)
      ];

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);
      ctx.globalAlpha = fade;

      ctx.strokeStyle = 'rgba(243,236,230,0.32)';
      ctx.lineWidth = 1.2;
      ctx.lineCap = 'round';

      for (const n of nodes) {
        const par = n.parentOrder !== undefined ? byOrder.get(n.parentOrder) : undefined;
        const A = par ? at(par) : you;
        const B = at(n);
        const mx = (A[0] + B[0]) * 0.5;
        const my = (A[1] + B[1]) * 0.5;
        const dx = B[0] - A[0];
        const dy = B[1] - A[1];
        const qx = mx - dy * n.bend;
        const qy = my + dx * n.bend;
        const p = ease(clamp((t1 - n.at) / n.dur, 0, 1));
        if (p <= 0) continue;

        // De Casteljau split at u = p so we draw only the active prefix without dashed gaps.
        const u = p;
        const q01x = A[0] + (qx - A[0]) * u;
        const q01y = A[1] + (qy - A[1]) * u;
        const q12x = qx + (B[0] - qx) * u;
        const q12y = qy + (B[1] - qy) * u;
        const hx = q01x + (q12x - q01x) * u;
        const hy = q01y + (q12y - q01y) * u;

        ctx.beginPath();
        ctx.moveTo(A[0], A[1]);
        ctx.quadraticCurveTo(q01x, q01y, hx, hy);
        ctx.stroke();

        if (p > 0 && p < 1) {
          ctx.save();
          ctx.globalAlpha = fade * Math.sin(p * Math.PI) * 0.9;
          ctx.fillStyle = '#F3ECE6';
          ctx.beginPath();
          ctx.arc(hx, hy, 2.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      const youR = 6.5 * pop(clamp(t1 / 0.7, 0, 1));
      ctx.fillStyle = '#FF7171';
      ctx.beginPath();
      ctx.arc(you[0], you[1], youR, 0, Math.PI * 2);
      ctx.fill();

      for (const n of nodes) {
        const p = clamp((t1 - n.at - n.dur * 0.75) / 0.6, 0, 1);
        const c = clamp((t1 - n.at - n.dur) / 0.7, 0, 1);
        const [x, y] = at(n);
        const r = 1.5 + 2.6 * pop(p);
        const oa = (0.22 + 0.78 * ease(p)) * (1 - ease(c));
        const ob = ease(c);

        if (oa > 0.005) {
          ctx.save();
          ctx.globalAlpha = fade * oa;
          ctx.fillStyle = '#F3ECE6';
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        if (ob > 0.005) {
          ctx.save();
          ctx.globalAlpha = fade * ob;
          ctx.fillStyle = MEDIUM_HEX[n.kind];
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      ctx.restore();
      if (!prefersReduced && !hidden) raf = requestAnimationFrame(draw);
    };

    draw(t0);
    return () => cancelAnimationFrame(raf);
  }, [w, h, cx, cy, nodes, prefersReduced, hidden]);

  const ratingLabel =
    ratingCount && ratingCount > 0
      ? `Reading your ${ratingCount} ${ratingCount === 1 ? 'rating' : 'ratings'}…`
      : 'Reading your ratings…';
  const captions = [ratingLabel, 'Finding shared themes…', 'Drawing threads…'];

  return (
    <div
      className="relative h-full w-full min-h-[420px] select-none overflow-hidden"
      role="img"
      aria-label="Loading: stars join up into your taste map"
    >
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      />

      <div className="tm-cap">
        <span className="tm-capst">
          {captions.map((label, i) => (
            <b
              key={label}
              style={{
                opacity: i === stepIdx ? 1 : 0,
                transform:
                  i === stepIdx
                    ? 'translateY(0)'
                    : i < stepIdx
                      ? 'translateY(-8px)'
                      : 'translateY(8px)'
              }}
            >
              {label}
            </b>
          ))}
        </span>
        <span className="tm-steps">
          {[0, 1, 2].map(i => (
            <i key={i} data-on={i <= stepIdx ? 'true' : 'false'} />
          ))}
        </span>
      </div>
    </div>
  );
}

type QuickNode = {
  key: string;
  depth: 1 | 2;
  parentKey?: string;
  title: string;
  kind: MediaType;
  x: number;
  y: number;
  lx: number;
  ly: number;
  sy: number;
  lw: number;
  tx: number;
  ty: number;
  dist: number;
  staying: boolean;
};

const PLACEHOLDER_WIDTHS = [118, 134, 96, 128, 108, 122, 114, 140, 102, 126, 98, 132];

/** L3+ · Quick-switch grey skeleton with radial shimmer + top 2px coral bar. */
export function ConstellationQuickSkeleton({
  width,
  height,
  previousPicks,
  nextFilter,
  seedKinds
}: {
  width: number;
  height: number;
  previousPicks: readonly ConstellationPick[];
  nextFilter: DiscoverFilter;
  seedKinds?: MediaType[];
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const prefersReduced = prefersReducedMotion();
  const hidden = useDocHidden();

  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const cx = w * 0.5;
  const cy = h * 0.5;

  const nodes = useMemo<QuickNode[]>(() => {
    const radius = Math.min(w, h) * 0.44;
    const rSeed = Math.max(92, radius * 0.48);
    const rPick = Math.max(178, radius * 0.96);

    const makeLabelBox = (x: number, y: number, title: string, fallbackW: number) => {
      const lw = title ? Math.min(176, Math.round(title.length * 6.7 + 14)) : fallbackW;
      const right = x >= cx - 4;
      const lx = Math.max(8, Math.min(w - lw - 8, right ? x + 15 : x - 15 - lw));
      return { lx, ly: y - 10, sy: y - 8, lw, tx: lx + 7, ty: y + 4.2 };
    };

    if (previousPicks.length > 0) {
      const seedsMap = new Map<
        number,
        { id: number; title: string; type: MediaType; picks: ConstellationPick[] }
      >();
      for (const p of previousPicks) {
        let entry = seedsMap.get(p.seedId);
        if (!entry) {
          entry = { id: p.seedId, title: p.seedTitle, type: p.seedType, picks: [] };
          seedsMap.set(p.seedId, entry);
        }
        entry.picks.push(p);
      }
      const seeds = [...seedsMap.values()];
      const nSeeds = Math.max(1, seeds.length);
      const list: QuickNode[] = [];

      seeds.forEach((s, si) => {
        const baseAngle = -Math.PI / 2 + (si / nSeeds) * Math.PI * 2;
        const sx = cx + Math.cos(baseAngle) * rSeed;
        const sy = cy + Math.sin(baseAngle) * rSeed;
        const sKey = `seed:${s.id}`;
        const labelText = s.title.length > 24 ? `${s.title.slice(0, 22)}…` : s.title;
        list.push({
          key: sKey,
          depth: 1,
          title: labelText,
          kind: s.type,
          x: sx,
          y: sy,
          ...makeLabelBox(sx, sy, labelText, 120),
          dist: Math.hypot(sx - cx, (sy - cy) * 1.3),
          staying: true
        });

        const kCount = s.picks.length;
        const fanSpread = kCount > 1 ? Math.min(0.68, (Math.PI * 1.4) / nSeeds) : 0;
        s.picks.forEach((p, pi) => {
          const offset = kCount === 1 ? 0 : (pi / (kCount - 1) - 0.5) * fanSpread;
          const pAngle = baseAngle + offset;
          const pDist = rPick + (pi % 2 === 0 ? 0 : -14);
          const px = cx + Math.cos(pAngle) * pDist;
          const py = cy + Math.sin(pAngle) * pDist;
          const pText = p.pickTitle.length > 24 ? `${p.pickTitle.slice(0, 22)}…` : p.pickTitle;
          list.push({
            key: `pick:${p.pickId}`,
            depth: 2,
            parentKey: sKey,
            title: pText,
            kind: p.pickType,
            x: px,
            y: py,
            ...makeLabelBox(px, py, pText, 124),
            dist: Math.hypot(px - cx, (py - cy) * 1.3),
            staying: nextFilter === 'all' || p.pickType === nextFilter
          });
        });
      });
      return list;
    }

    // Cold quick-switch (repeat open before picks arrive): ring placeholders around YOU.
    const kinds = seedKinds?.length ? seedKinds.slice(0, 6) : DEFAULT_KINDS;
    const nSeeds = Math.max(1, kinds.length);
    const fanSpread = Math.min(0.68, (Math.PI * 1.4) / nSeeds);
    const list: QuickNode[] = [];
    kinds.forEach((k, si) => {
      const ang = -Math.PI / 2 + (si / nSeeds) * Math.PI * 2;
      const sx = cx + Math.cos(ang) * rSeed;
      const sy = cy + Math.sin(ang) * rSeed;
      const sKey = `ph-s:${si}`;
      list.push({
        key: sKey,
        depth: 1,
        title: '',
        kind: k,
        x: sx,
        y: sy,
        ...makeLabelBox(sx, sy, '', PLACEHOLDER_WIDTHS[si % PLACEHOLDER_WIDTHS.length]),
        dist: Math.hypot(sx - cx, (sy - cy) * 1.3),
        staying: true
      });
      for (let j = 0; j < 2; j++) {
        const pAngle = ang + (j === 0 ? -0.5 : 0.5) * fanSpread;
        const pDist = rPick + (j % 2 === 0 ? 0 : -14);
        const px = cx + Math.cos(pAngle) * pDist;
        const py = cy + Math.sin(pAngle) * pDist;
        const idx = si * 2 + j;
        list.push({
          key: `ph-p:${idx}`,
          depth: 2,
          parentKey: sKey,
          title: '',
          kind: nextFilter === 'all' ? DEFAULT_KINDS[idx % DEFAULT_KINDS.length] : nextFilter,
          x: px,
          y: py,
          ...makeLabelBox(px, py, '', PLACEHOLDER_WIDTHS[idx % PLACEHOLDER_WIDTHS.length]),
          dist: Math.hypot(px - cx, (py - cy) * 1.3),
          staying: true
        });
      }
    });
    return list;
  }, [w, h, cx, cy, previousPicks, nextFilter, seedKinds]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    const byKey = new Map(nodes.map(n => [n.key, n]));
    const maxSweep = Math.max(480, Math.min(w, h) * 0.65);
    const t0 = performance.now();
    let raf = 0;

    const draw = (now: number) => {
      const elapsed = prefersReduced ? 0 : (now - t0) / 1000;
      if (barRef.current) {
        const barX = prefersReduced ? 120 : (((elapsed * 0.9) % 1) * 433 - 100).toFixed(1);
        barRef.current.style.transform = `translateX(${barX}%)`;
      }

      const shimmerAt = (dist: number) => {
        if (prefersReduced) return 0.08;
        const wave = ((elapsed * 300) % maxSweep) - 80;
        const x = clamp(1 - Math.abs(dist - wave) / 110, 0, 1);
        return 0.06 + 0.075 * x * x * (3 - 2 * x);
      };
      const outP = prefersReduced ? 1 : ease(clamp(elapsed / 0.2, 0, 1));

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      // Edges
      for (const n of nodes) {
        const par = n.parentKey ? byKey.get(n.parentKey) : undefined;
        const x1 = par ? par.x : cx;
        const y1 = par ? par.y : cy;
        const sh = shimmerAt(n.dist);
        const hasTitle = n.title.length > 0;
        const skelOp = hasTitle ? (n.staying ? outP * sh : 0) : sh;
        const realOp = hasTitle ? 1 - outP : 0;

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.globalAlpha = skelOp * 0.85;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(n.x, n.y);
        ctx.stroke();

        if (hasTitle && realOp > 0.005) {
          ctx.strokeStyle = 'rgba(255,255,255,0.13)';
          ctx.lineWidth = 1.1;
          ctx.globalAlpha = realOp;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(n.x, n.y);
          ctx.stroke();
        }
      }

      // Nodes & label pills
      ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
      ctx.textBaseline = 'alphabetic';
      for (const n of nodes) {
        const sh = shimmerAt(n.dist);
        const hasTitle = n.title.length > 0;
        const skelOp = hasTitle ? (n.staying ? outP * sh : 0) : sh;
        const realOp = hasTitle ? 1 - outP : 0;
        const scale = hasTitle && !n.staying ? 1 - 0.04 * outP : 1;

        if (skelOp > 0.002) {
          ctx.save();
          ctx.globalAlpha = skelOp;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.roundRect(n.lx, n.sy, n.lw, 16, 4);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(n.x, n.y, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        if (hasTitle && realOp > 0.005) {
          ctx.save();
          ctx.globalAlpha = realOp;
          if (scale !== 1) {
            ctx.translate(n.x, n.y);
            ctx.scale(scale, scale);
            ctx.translate(-n.x, -n.y);
          }
          ctx.fillStyle = '#141012';
          ctx.strokeStyle = 'rgba(255,255,255,0.1)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(n.lx, n.ly, n.lw, 20, 4);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#F3ECE6';
          ctx.fillText(n.title, n.tx, n.ty);

          ctx.fillStyle = '#141012';
          ctx.strokeStyle = MEDIUM_HEX[n.kind];
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(n.x, n.y, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = MEDIUM_HEX[n.kind];
          ctx.beginPath();
          ctx.arc(n.x, n.y, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#FF7171';
      ctx.beginPath();
      ctx.arc(cx, cy, 22, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#1A1012';
      ctx.font = '800 12px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('YOU', cx, cy + 4.5);

      ctx.restore();
      if (!prefersReduced && !hidden) raf = requestAnimationFrame(draw);
    };

    draw(t0);
    return () => cancelAnimationFrame(raf);
  }, [w, h, cx, cy, nodes, prefersReduced, hidden]);

  return (
    <div
      className="relative h-full w-full min-h-[420px] select-none overflow-hidden"
      role="status"
      aria-label="Updating recommendations"
    >
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      />

      <div className="tm-qbar">
        <i ref={barRef} style={{ transform: 'translateX(120%)' }} />
      </div>
    </div>
  );
}
