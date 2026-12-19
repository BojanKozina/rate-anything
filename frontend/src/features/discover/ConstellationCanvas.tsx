import { useEffect, useMemo, useRef, useState } from 'react';
import { useDocHidden } from './NightSky';
import { MEDIUM_HEX, MEDIUM_NAME } from './api';
import type { ConstellationPick } from './api';
import type { MediaType } from '@/features/library/labels';

type NodeKind = 'you' | 'seed' | 'pick';

type LayoutNode = {
  key: string;
  kind: NodeKind;
  x: number;
  y: number;
  r: number;
  color: string;
  label: string;
  sub?: string;
  mediaType?: MediaType;
  seedId?: number;
  pick?: ConstellationPick;
  angle: number;
};

type Edge = {
  fromKey: string;
  toKey: string;
  cpx: number;
  cpy: number;
  color: string;
  pickId?: number;
  seedId: number;
};

type Props = {
  picks: ConstellationPick[];
  selectedPickId: number | null;
  revealKey?: number;
  onSelectPick: (pickId: number) => void;
  onOpenSeed: (seedType: MediaType, seedId: number) => void;
  onOpenPick: (pick: ConstellationPick) => void;
  paused?: boolean;
};

const easeCubic = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

function curvedMid(x1: number, y1: number, x2: number, y2: number, bend: number) {
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  return {
    cpx: mx + (-dy / len) * bend,
    cpy: my + (dx / len) * bend
  };
}

function rectsOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function ConstellationCanvas({
  picks,
  selectedPickId,
  revealKey = 0,
  onSelectPick,
  onOpenSeed,
  onOpenPick,
  paused = false
}: Props) {
  const hidden = useDocHidden();
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const revealRef = useRef<{ key: number; t0: number } | null>(null);
  const [size, setSize] = useState({ w: 860, h: 620 });
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const ro = new ResizeObserver(entries => {
      const box = entries[0]?.contentRect;
      if (box && box.width > 0 && box.height > 0) {
        setSize({ w: Math.round(box.width), h: Math.round(box.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const graph = useMemo(() => {
    const { w, h } = size;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const radius = Math.min(w, h) * 0.44;
    const rSeed = Math.max(92, radius * 0.48);
    const rPick = Math.max(178, radius * 0.96);

    const seedsMap = new Map<
      number,
      { id: number; title: string; type: MediaType; rating: number; picks: ConstellationPick[] }
    >();
    for (const p of picks) {
      let entry = seedsMap.get(p.seedId);
      if (!entry) {
        entry = { id: p.seedId, title: p.seedTitle, type: p.seedType, rating: p.seedRating, picks: [] };
        seedsMap.set(p.seedId, entry);
      }
      entry.picks.push(p);
    }
    const seeds = [...seedsMap.values()];

    const nodes: LayoutNode[] = [
      {
        key: 'you',
        kind: 'you',
        x: cx,
        y: cy,
        r: 22,
        color: '#ff7171',
        label: 'You',
        angle: 0
      }
    ];
    const edges: Edge[] = [];
    const nSeeds = Math.max(1, seeds.length);

    seeds.forEach((s, si) => {
      const baseAngle = -Math.PI / 2 + (si / nSeeds) * Math.PI * 2;
      const sx = cx + Math.cos(baseAngle) * rSeed;
      const sy = cy + Math.sin(baseAngle) * rSeed;
      const sKey = `seed:${s.id}`;
      const sColor = MEDIUM_HEX[s.type];

      nodes.push({
        key: sKey,
        kind: 'seed',
        x: sx,
        y: sy,
        r: 14,
        color: sColor,
        label: s.title,
        sub: s.rating ? `★ ${s.rating.toFixed(1)}` : undefined,
        mediaType: s.type,
        seedId: s.id,
        angle: baseAngle
      });

      const sCurve = curvedMid(cx, cy, sx, sy, (si % 2 === 0 ? 1 : -1) * 18);
      edges.push({
        fromKey: 'you',
        toKey: sKey,
        ...sCurve,
        color: sColor,
        seedId: s.id
      });

      const kCount = s.picks.length;
      const fanSpread = kCount > 1 ? Math.min(0.68, (Math.PI * 1.4) / nSeeds) : 0;
      s.picks.forEach((p, pi) => {
        const offset = kCount === 1 ? 0 : ((pi / (kCount - 1)) - 0.5) * fanSpread;
        const pAngle = baseAngle + offset;
        // Slight radial stagger avoids two sibling picks colliding when tightly packed.
        const pDist = rPick + (pi % 2 === 0 ? 0 : -14);
        const px = cx + Math.cos(pAngle) * pDist;
        const py = cy + Math.sin(pAngle) * pDist;
        const pKey = `pick:${p.pickId}`;
        const pColor = MEDIUM_HEX[p.pickType];

        nodes.push({
          key: pKey,
          kind: 'pick',
          x: px,
          y: py,
          r: 12,
          color: pColor,
          label: p.pickTitle,
          sub: `${p.match}%`,
          mediaType: p.pickType,
          seedId: s.id,
          pick: p,
          angle: pAngle
        });

        const pCurve = curvedMid(sx, sy, px, py, (pi % 2 === 0 ? -1 : 1) * 20);
        edges.push({
          fromKey: sKey,
          toKey: pKey,
          ...pCurve,
          color: pColor,
          pickId: p.pickId,
          seedId: s.id
        });
      });
    });

    return { nodes, edges };
  }, [picks, size]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    canvas.style.width = `${size.w}px`;
    canvas.style.height = `${size.h}px`;

    const nodeByKey = new Map(graph.nodes.map(n => [n.key, n]));
    const selectedPick = picks.find(p => p.pickId === selectedPickId) ?? null;
    const activeKey = hoveredKey ?? focusedKey;
    const hoveredNode = activeKey ? nodeByKey.get(activeKey) ?? null : null;
    const focusSeedId =
      hoveredNode?.seedId ??
      selectedPick?.seedId ??
      null;
    const focusPickId =
      hoveredNode?.kind === 'pick'
        ? hoveredNode.pick?.pickId ?? null
        : selectedPick?.pickId ?? null;

    if (revealKey > 0 && revealRef.current?.key !== revealKey) {
      revealRef.current = { key: revealKey, t0: performance.now() };
    } else if (revealKey === 0) {
      revealRef.current = null;
    }

    let raf = 0;
    const draw = (nowMs: number) => {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size.w, size.h);

      // Subtle guide rings around "You"
      const cx = size.w * 0.5;
      const cy = size.h * 0.5;
      const radius = Math.min(size.w, size.h) * 0.44;
      const rEdge = Math.max(200, radius * 0.96);
      const revStart = revealRef.current && revealRef.current.key === revealKey ? revealRef.current.t0 : null;
      const revElapsed = revStart !== null ? Math.max(0, nowMs - revStart) : null;
      const revProgress = (x: number, y: number) => {
        if (revElapsed === null) return 1;
        if (reduced) return revElapsed >= 150 ? 1 : easeCubic(revElapsed / 150);
        const d = Math.hypot(x - cx, (y - cy) * 1.3);
        const delay = Math.min(380, (d / rEdge) * 380);
        return revElapsed >= delay + 320
          ? 1
          : easeCubic(Math.max(0, Math.min(1, (revElapsed - delay) / 320)));
      };

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
      ctx.lineWidth = 1;
      for (const frac of [0.48, 0.94]) {
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(88, radius * frac), 0, Math.PI * 2);
        ctx.stroke();
      }

      const tPulse = ((nowMs % 2400) / 2400);

      // 1. Curved edges
      for (const e of graph.edges) {
        const a = nodeByKey.get(e.fromKey);
        const b = nodeByKey.get(e.toKey);
        if (!a || !b) continue;

        const rp = revProgress(b.x, b.y);
        if (rp < 1) {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = `rgba(255, 255, 255, ${((1 - rp) * 0.08 * 0.85).toFixed(3)})`;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
        if (rp <= 0.001) continue;

        const onSeed = focusSeedId !== null && e.seedId === focusSeedId;
        const onPick = e.pickId !== undefined && e.pickId === focusPickId;
        const active = onPick || (!e.pickId && onSeed);

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(e.cpx, e.cpy, b.x, b.y);
        ctx.strokeStyle = active
          ? e.color
          : onSeed
            ? 'rgba(255,255,255,0.28)'
            : 'rgba(255,255,255,0.10)';
        ctx.globalAlpha = (active ? 0.9 : 1) * rp;
        ctx.lineWidth = active ? 2.2 : 1.1;
        ctx.stroke();
        ctx.globalAlpha = 1;

        if (active && !reduced && rp >= 0.98) {
          const mt = 1 - tPulse;
          const px = mt * mt * a.x + 2 * mt * tPulse * e.cpx + tPulse * tPulse * b.x;
          const py = mt * mt * a.y + 2 * mt * tPulse * e.cpy + tPulse * tPulse * b.y;
          ctx.beginPath();
          ctx.arc(px, py, 3, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
        }
      }

      // 2. Nodes
      for (const n of graph.nodes) {
        const rp = n.kind === 'you' ? 1 : revProgress(n.x, n.y);
        if (rp < 1 && n.kind !== 'you') {
          ctx.beginPath();
          ctx.arc(n.x, n.y, 9, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 255, 255, ${((1 - rp) * 0.08).toFixed(3)})`;
          ctx.fill();
        }
        if (rp <= 0.001) continue;

        const isSelected = n.kind === 'pick' && n.pick?.pickId === selectedPickId;
        const isHovered = n.key === activeKey;
        const isFocused = n.key === focusedKey;
        const isDimmed =
          focusSeedId !== null &&
          n.kind !== 'you' &&
          n.seedId !== focusSeedId &&
          !isSelected &&
          !isHovered;

        ctx.save();
        if (rp < 1) {
          const sc = 0.96 + 0.04 * rp;
          ctx.translate(n.x, n.y);
          ctx.scale(sc, sc);
          ctx.translate(-n.x, -n.y);
        }
        ctx.globalAlpha = (isDimmed ? 0.42 : 1) * rp;

        if (isSelected || isHovered || n.kind === 'you') {
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.r + (isSelected ? 7 : 5), 0, Math.PI * 2);
          ctx.fillStyle = isSelected ? 'rgba(255, 113, 113, 0.24)' : 'rgba(255, 255, 255, 0.12)';
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fillStyle = n.kind === 'you' ? '#ff7171' : '#161214';
        ctx.fill();
        ctx.lineWidth = isSelected ? 2.6 : n.kind === 'you' ? 0 : 2;
        ctx.strokeStyle = isSelected ? '#ff7171' : n.color;
        if (n.kind !== 'you' || isSelected) ctx.stroke();

        if (isFocused) {
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.r + 6, 0, Math.PI * 2);
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#ff7171';
          ctx.stroke();
        }

        // Inner colored dot for seed/pick
        if (n.kind !== 'you') {
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.kind === 'seed' ? 5.5 : 4.5, 0, Math.PI * 2);
          ctx.fillStyle = n.color;
          ctx.fill();
        }
        ctx.restore();
      }

      // 3. Greedy non-overlapping labels (selected/hovered win priority)
      const placed: { x: number; y: number; w: number; h: number }[] = [];
      const sortedForLabels = [...graph.nodes].sort((a, b) => {
        const score = (n: LayoutNode) =>
          (n.kind === 'you' ? 100 : 0) +
          (n.pick?.pickId === selectedPickId ? 80 : 0) +
          (n.key === hoveredKey ? 60 : 0) +
          (n.kind === 'seed' ? 20 : 10);
        return score(b) - score(a);
      });

      ctx.textBaseline = 'middle';
      for (const n of sortedForLabels) {
        if (n.kind === 'you') {
          ctx.font = '700 11px "Segoe UI", sans-serif';
          ctx.fillStyle = '#0b0909';
          ctx.textAlign = 'center';
          ctx.fillText('YOU', n.x, n.y + 0.5);
          placed.push({ x: n.x - 24, y: n.y - 24, w: 48, h: 48 });
          continue;
        }

        const isSel = n.kind === 'pick' && n.pick?.pickId === selectedPickId;
        const isHov = n.key === activeKey;
        ctx.font = `${n.kind === 'seed' || isSel ? 700 : 600} ${n.kind === 'seed' ? 12 : 11.5}px "Segoe UI", sans-serif`;

        const text = n.label.length > 24 ? `${n.label.slice(0, 22)}…` : n.label;
        const tw = Math.ceil(ctx.measureText(text).width) + 12;
        const th = 22;

        // Place outward from center when on left/right, below/above near top/bottom
        const cos = Math.cos(n.angle);
        const sin = Math.sin(n.angle);
        const candidates = [
          {
            lx: Math.max(8, Math.min(size.w - tw - 8, cos >= 0 ? n.x + n.r + 8 : n.x - n.r - 8 - tw)),
            ly: Math.max(8, Math.min(size.h - th - 8, n.y - th * 0.5))
          },
          {
            lx: Math.max(8, Math.min(size.w - tw - 8, n.x - tw * 0.5)),
            ly: Math.max(8, Math.min(size.h - th - 8, sin >= 0 ? n.y + n.r + 6 : n.y - n.r - 6 - th))
          },
          {
            lx: Math.max(8, Math.min(size.w - tw - 8, n.x - tw * 0.5)),
            ly: Math.max(8, Math.min(size.h - th - 8, n.y + n.r + 8))
          }
        ];

        const spot = candidates.find(
          c => !placed.some(p => rectsOverlap({ x: c.lx, y: c.ly, w: tw, h: th }, p))
        );
        if (!spot && !isSel && !isHov) continue;

        const chosen = spot ?? candidates[0];
        placed.push({ x: chosen.lx, y: chosen.ly, w: tw, h: th });

        const rp = revProgress(n.x, n.y);
        if (rp < 1) {
          ctx.fillStyle = `rgba(255, 255, 255, ${((1 - rp) * 0.08).toFixed(3)})`;
          ctx.beginPath();
          ctx.roundRect(chosen.lx, n.y - 8, tw, 16, 4);
          ctx.fill();
        }
        if (rp <= 0.001) continue;

        ctx.save();
        if (rp < 1) {
          const sc = 0.96 + 0.04 * rp;
          ctx.translate(n.x, n.y);
          ctx.scale(sc, sc);
          ctx.translate(-n.x, -n.y);
        }
        ctx.globalAlpha = rp;
        ctx.fillStyle = isSel ? 'rgba(255, 113, 113, 0.16)' : 'rgba(18, 14, 16, 0.88)';
        ctx.strokeStyle = isSel
          ? 'rgba(255, 113, 113, 0.65)'
          : isHov
            ? 'rgba(255, 255, 255, 0.35)'
            : 'rgba(255, 255, 255, 0.10)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(chosen.lx, chosen.ly, tw, th, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isSel || isHov ? '#ffffff' : 'rgba(255, 255, 255, 0.84)';
        ctx.textAlign = 'left';
        ctx.fillText(text, chosen.lx + 6, chosen.ly + th * 0.5 + 0.5);
        ctx.restore();
      }

      ctx.restore();
      // Only loop while something moves: the reveal sweep or the selected thread's pulse.
      const revealing = revElapsed !== null && revElapsed < (reduced ? 160 : 750);
      if (!hidden && !paused && (revealing || (!reduced && focusPickId !== null))) {
        raf = requestAnimationFrame(draw);
      }
    };

    if (reduced && revealKey === 0) {
      draw(0);
    } else {
      raf = requestAnimationFrame(draw);
    }
    return () => cancelAnimationFrame(raf);
  }, [focusedKey, graph, hoveredKey, picks, revealKey, selectedPickId, size, hidden, paused]);

  const hitAt = (clientX: number, clientY: number): LayoutNode | null => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: LayoutNode | null = null;
    let bestDist = 28;
    for (const n of graph.nodes) {
      if (n.kind === 'you') continue;
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < bestDist) {
        best = n;
        bestDist = d;
      }
    }
    return best;
  };

  return (
    <div ref={hostRef} className="relative h-full w-full min-h-[420px] select-none overflow-hidden">
      <canvas
        ref={canvasRef}
        aria-label="Recommendation constellation graph"
        className={hoveredKey ? 'cursor-pointer' : 'cursor-default'}
        onMouseMove={e => {
          const hit = hitAt(e.clientX, e.clientY);
          setHoveredKey(hit ? hit.key : null);
        }}
        onMouseLeave={() => setHoveredKey(null)}
        onClick={e => {
          const hit = hitAt(e.clientX, e.clientY);
          if (!hit) return;
          if (hit.kind === 'pick' && hit.pick) {
            onSelectPick(hit.pick.pickId);
          } else if (hit.kind === 'seed' && hit.mediaType && hit.seedId) {
            const firstChild = picks.find(p => p.seedId === hit.seedId);
            if (firstChild) onSelectPick(firstChild.pickId);
            else onOpenSeed(hit.mediaType, hit.seedId);
          }
        }}
        onDoubleClick={e => {
          const hit = hitAt(e.clientX, e.clientY);
          if (!hit) return;
          if (hit.kind === 'pick' && hit.pick) onOpenPick(hit.pick);
          else if (hit.kind === 'seed' && hit.mediaType && hit.seedId) onOpenSeed(hit.mediaType, hit.seedId);
        }}
      />

      {/* Accessible keyboard / screen-reader mirror of interactive canvas nodes */}
      <div className="sr-only" role="region" aria-label="Constellation threads">
        {graph.nodes.map(n => {
          if (n.kind === 'seed' && n.mediaType && n.seedId) {
            const seedType = n.mediaType;
            const seedId = n.seedId;
            return (
              <button
                key={n.key}
                type="button"
                aria-label={`Rated ${MEDIUM_NAME[seedType].toLowerCase()}: ${n.label}${n.sub ? ` (${n.sub})` : ''}. Activate to select its thread, activate again to open details.`}
                onFocus={() => setFocusedKey(n.key)}
                onBlur={() => setFocusedKey(prev => (prev === n.key ? null : prev))}
                onClick={() => {
                  // Mirror canvas click then double-click: first select the branch, then open.
                  const firstChild = picks.find(p => p.seedId === seedId);
                  const onBranch = picks.some(p => p.seedId === seedId && p.pickId === selectedPickId);
                  if (firstChild && !onBranch) onSelectPick(firstChild.pickId);
                  else onOpenSeed(seedType, seedId);
                }}
              >
                {n.label}
              </button>
            );
          }
          if (n.kind === 'pick' && n.pick) {
            const p = n.pick;
            return (
              <button
                key={n.key}
                type="button"
                aria-pressed={p.pickId === selectedPickId}
                aria-label={`Recommended ${MEDIUM_NAME[p.pickType].toLowerCase()}: ${p.pickTitle}, ${p.match}% match from ${p.seedTitle}. Activate to select, activate again to open details.`}
                onFocus={() => setFocusedKey(n.key)}
                onBlur={() => setFocusedKey(prev => (prev === n.key ? null : prev))}
                onClick={() => (p.pickId === selectedPickId ? onOpenPick(p) : onSelectPick(p.pickId))}
              >
                {p.pickTitle}
              </button>
            );
          }
          return null;
        })}
      </div>

      {/* Legend along the bottom left of the canvas */}
      <div className="pointer-events-none absolute bottom-4 left-6 flex items-center gap-4 text-micro text-white/60">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-games" /> Games
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-movies" /> Movies
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-books" /> Books
        </span>
        <span className="text-white/60">Click or Tab a node to inspect · Double-click or Enter to open</span>
      </div>
    </div>
  );
}
