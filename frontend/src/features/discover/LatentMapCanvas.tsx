import { useEffect, useMemo, useRef, useState } from 'react';
import { MEDIUM_HEX } from './api';
import type { SvdMapNode } from './api';
import { projectSvdTo2D } from './pca';
import type { MediaType } from '@/features/library/labels';

type Props = {
  nodes: SvdMapNode[];
  selectedPickId: number | null;
  onSelectPick: (pickId: number) => void;
  onOpenItem: (kind: MediaType, id: number) => void;
};

type ScreenPoint = {
  key: string;
  sx: number;
  sy: number;
  node?: SvdMapNode;
  isYou?: boolean;
};

export function LatentMapCanvas({ nodes, selectedPickId, onSelectPick, onOpenItem }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 860, h: 620 });
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const sync = (w: number, h: number) => {
      if (w > 0 && h > 0) setSize({ w: Math.round(w), h: Math.round(h) });
    };
    const init = el.getBoundingClientRect();
    sync(init.width, init.height);
    const ro = new ResizeObserver(entries => {
      const box = entries[0]?.contentRect;
      if (box) sync(box.width, box.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const points = useMemo(() => {
    const proj = projectSvdTo2D(nodes);
    const padX = 95;
    const padY = 64;
    const spanW = Math.max(120, size.w - padX * 2);
    const spanH = Math.max(120, size.h - padY * 2);
    return proj.map(p => ({
      key: p.key,
      sx: padX + ((p.x + 1) * 0.5) * spanW,
      sy: padY + ((1 - p.y) * 0.5) * spanH,
      node: p.node,
      isYou: p.isYou
    }));
  }, [nodes, size]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    canvas.style.width = `${size.w}px`;
    canvas.style.height = `${size.h}px`;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size.w, size.h);

    const cx = size.w * 0.5;
    const cy = size.h * 0.5;

    // Crosshairs for PC1 / PC2 axes
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(40, cy);
    ctx.lineTo(size.w - 40, cy);
    ctx.moveTo(cx, 32);
    ctx.lineTo(cx, size.h - 42);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = '600 10.5px "Segoe UI", sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.34)';
    ctx.textAlign = 'right';
    ctx.fillText('PC1 · Latent Axis 1 →', size.w - 42, cy - 8);
    ctx.textAlign = 'left';
    ctx.fillText('↑ PC2 · Latent Axis 2', cx + 10, 42);

    const byId = new Map<number, ScreenPoint>();
    for (const p of points) if (p.node) byId.set(p.node.nodeId, p);

    // Connect selected pick to its anchor seed + YOU
    const selPt = points.find(p => p.node?.role === 'pick' && p.node.nodeId === selectedPickId);
    const youPt = points.find(p => p.isYou);
    if (selPt?.node) {
      const anchor = selPt.node.seedId ? byId.get(selPt.node.seedId) : youPt;
      if (anchor) {
        ctx.beginPath();
        ctx.moveTo(anchor.sx, anchor.sy);
        ctx.lineTo(selPt.sx, selPt.sy);
        ctx.strokeStyle = '#ff7171';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }

    // Draw nodes
    for (const p of points) {
      if (!Number.isFinite(p.sx) || !Number.isFinite(p.sy)) continue;
      if (p.isYou) {
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, 22, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 113, 113, 0.16)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(p.sx, p.sy, 11, 0, Math.PI * 2);
        ctx.fillStyle = '#ff7171';
        ctx.fill();

        ctx.font = '800 10.5px "Segoe UI", sans-serif';
        ctx.fillStyle = '#ff7171';
        ctx.textAlign = 'center';
        ctx.fillText('YOU (centroid)', p.sx, p.sy - 18);
        continue;
      }
      if (!p.node) continue;

      const color = MEDIUM_HEX[p.node.kind];
      const isPick = p.node.role === 'pick';
      const isSel = isPick && p.node.nodeId === selectedPickId;
      const isHov = p.key === hoveredKey || p.key === focusedKey;

      if (p.key === focusedKey) {
        // Keyboard focus ring for the sr-only mirror buttons.
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, 17, 0, Math.PI * 2);
        ctx.strokeStyle = '#ff7171';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      if (isSel || isHov) {
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, 14, 0, Math.PI * 2);
        ctx.fillStyle = isSel ? 'rgba(255, 113, 113, 0.28)' : 'rgba(255,255,255,0.14)';
        ctx.fill();
      }

      if (isPick) {
        // Recommended picks are circles
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, isSel ? 8 : 6.5, 0, Math.PI * 2);
        ctx.fillStyle = '#141012';
        ctx.fill();
        ctx.lineWidth = isSel ? 2.5 : 2;
        ctx.strokeStyle = isSel ? '#ff7171' : color;
        ctx.stroke();
      } else {
        // Rated shelf items are rotated diamonds so you distinguish your history from picks at a glance
        ctx.save();
        ctx.translate(p.sx, p.sy);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = color;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.fillRect(-5.5, -5.5, 11, 11);
        ctx.strokeRect(-5.5, -5.5, 11, 11);
        ctx.restore();
      }
    }

    // Labels with priority (Selected > Hovered > Your Rated Items > Picks),
    // reserving YOU (centroid) + trying 4 directions so no label overlaps YOU.
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    if (youPt) {
      placed.push({ x: youPt.sx - 58, y: youPt.sy - 30, w: 116, h: 48 });
    }
    const sorted = [...points].sort((a, b) => {
      const score = (p: ScreenPoint) =>
        (p.node?.nodeId === selectedPickId ? 100 : 0) +
        (p.key === hoveredKey || p.key === focusedKey ? 80 : 0) +
        (p.node && p.node.role !== 'pick' ? 40 : 10);
      return score(b) - score(a);
    });

    const overlaps = (a: { x: number; y: number; w: number; h: number }) =>
      placed.some(b => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y);

    ctx.textBaseline = 'middle';
    for (const p of sorted) {
      if (p.isYou || !p.node || !Number.isFinite(p.sx) || !Number.isFinite(p.sy)) continue;
      const isSel = p.node.role === 'pick' && p.node.nodeId === selectedPickId;
      const isHov = p.key === hoveredKey || p.key === focusedKey;
      const isMine = p.node.role !== 'pick';
      const text = p.node.title.length > 22 ? `${p.node.title.slice(0, 20)}…` : p.node.title;
      ctx.font = `${isMine || isSel ? 700 : 500} 11px "Segoe UI", sans-serif`;
      const tw = Math.ceil(ctx.measureText(text).width) + 10;
      const th = 20;

      const clampX = (v: number) => Math.max(8, Math.min(size.w - tw - 8, v));
      const clampY = (v: number) => Math.max(8, Math.min(size.h - th - 8, v));
      const candidates = [
        { x: clampX(p.sx + 10), y: clampY(p.sy - th * 0.5), w: tw, h: th },
        { x: clampX(p.sx - 10 - tw), y: clampY(p.sy - th * 0.5), w: tw, h: th },
        { x: clampX(p.sx - tw * 0.5), y: clampY(p.sy + 11), w: tw, h: th },
        { x: clampX(p.sx - tw * 0.5), y: clampY(p.sy - 11 - th), w: tw, h: th }
      ];
      const hitSpot = candidates.find(c => !overlaps(c));
      if (!hitSpot && !isSel && !isHov) continue;
      const box = hitSpot ?? candidates[0];
      const { x: lx, y: ly } = box;
      placed.push(box);

      ctx.fillStyle = isSel
        ? 'rgba(255, 113, 113, 0.20)'
        : isMine
          ? 'rgba(26, 20, 22, 0.92)'
          : 'rgba(18, 14, 16, 0.80)';
      ctx.strokeStyle = isSel ? 'rgba(255,113,113,0.75)' : isMine ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(lx, ly, tw, th, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isSel || isHov || isMine ? '#ffffff' : 'rgba(255,255,255,0.72)';
      ctx.textAlign = 'left';
      ctx.fillText(text, lx + 5, ly + th * 0.5 + 0.5);
    }

    ctx.restore();
  }, [focusedKey, hoveredKey, points, selectedPickId, size]);

  const hitAt = (clientX: number, clientY: number): ScreenPoint | null => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: ScreenPoint | null = null;
    let bestDist = 24;
    for (const p of points) {
      if (p.isYou || !p.node) continue;
      const d = Math.hypot(p.sx - x, p.sy - y);
      if (d < bestDist) {
        best = p;
        bestDist = d;
      }
    }
    return best;
  };

  return (
    <div ref={hostRef} className="relative h-full w-full min-h-[420px] select-none overflow-hidden">
      <canvas
        ref={canvasRef}
        aria-label="2D PCA latent taste map"
        className={hoveredKey ? 'cursor-pointer' : 'cursor-default'}
        onMouseMove={e => setHoveredKey(hitAt(e.clientX, e.clientY)?.key ?? null)}
        onMouseLeave={() => setHoveredKey(null)}
        onClick={e => {
          const hit = hitAt(e.clientX, e.clientY);
          if (!hit?.node) return;
          if (hit.node.role === 'pick') onSelectPick(hit.node.nodeId);
          else onOpenItem(hit.node.kind, hit.node.nodeId);
        }}
        onDoubleClick={e => {
          const hit = hitAt(e.clientX, e.clientY);
          if (hit?.node) onOpenItem(hit.node.kind, hit.node.nodeId);
        }}
      />
      <div className="sr-only" role="region" aria-label="2D taste map nodes">
        {points.map(pt => {
          const n = pt.node;
          if (pt.isYou || !n) return null;
          const isPick = n.role === 'pick';
          return (
            <button
              key={pt.key}
              type="button"
              aria-pressed={isPick ? n.nodeId === selectedPickId : undefined}
              aria-label={`${isPick ? 'Recommended' : 'Rated'} ${n.kind}: ${n.title}. Activate to open details.`}
              onFocus={() => {
                setFocusedKey(pt.key);
                if (isPick) onSelectPick(n.nodeId);
              }}
              onBlur={() => setFocusedKey(prev => (prev === pt.key ? null : prev))}
              onClick={() =>
                isPick && n.nodeId !== selectedPickId ? onSelectPick(n.nodeId) : onOpenItem(n.kind, n.nodeId)
              }
            >
              {n.title}
            </button>
          );
        })}
      </div>
      <div className="pointer-events-none absolute bottom-4 left-6 flex items-center gap-4 text-micro text-white/60">
        <span>◆ Your rated titles</span>
        <span>○ Recommended picks</span>
        <span className="text-coral">● You centroid</span>
        <span className="text-white/40">Live 2D PCA projection over latent semantic vectors</span>
      </div>
    </div>
  );
}
