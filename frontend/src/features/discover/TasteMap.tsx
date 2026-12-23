import { useEffect, useMemo, useRef } from 'react';
import { Cover } from '@/components/controls';
import { useReducedMotion } from '@/components/motion';
import type { MediaType } from '@/features/library/labels';
import { MEDIUM_HEX, MEDIUM_NAME } from './api';
import type { ConstellationPick } from './api';

/** One cover on the map. `par` is the index of the title it grew out of, or -1 for You. */
export type MapNode = {
  key: string;
  id: number;
  title: string;
  type: MediaType;
  cover: string | null;
  ang: number;
  par: number;
  /** Its own drift, and how far its thread bows. */
  ph: number;
  bend: number;
};

/** The same numbers every visit, so the sky and the threads never jump between loads. */
const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const SKY = (() => {
  const r = random(7);
  return Array.from({ length: 190 }, () => {
    const z = r();
    return { x: r(), y: r(), z, r: 0.4 + z * z * 1.4, o: 0.12 + r() * 0.45, tw: r() < 0.3, p: r() * 6.28 };
  });
})();

const PLACEHOLDER: MediaType[] = ['game', 'movie', 'book', 'book', 'game', 'movie'];

/** Your titles in a ring round You, and what each led to fanned out behind it. */
export function layoutMap(picks: readonly ConstellationPick[], kinds: readonly MediaType[] = PLACEHOLDER): MapNode[] {
  const r = random(9);
  const loose = () => ({ ph: r() * 6.28, bend: (r() < 0.5 ? -1 : 1) * (0.07 + r() * 0.07) });
  const seeds = picks.length
    ? [...new Map(picks.map(p => [p.seedId, p])).values()].map(p => ({
        id: p.seedId, title: p.seedTitle, type: p.seedType, cover: p.seedCover,
        kids: picks.filter(k => k.seedId === p.seedId).map(k => ({ id: k.pickId, title: k.pickTitle, type: k.pickType, cover: k.pickCover }))
      }))
    : (kinds.length ? kinds : PLACEHOLDER).slice(0, 6).map((type, i) => ({
        id: -1 - i, title: 'A title you like', type, cover: null,
        kids: [0, 1].map(j => ({ id: -10 - i * 2 - j, title: 'Something close', type: PLACEHOLDER[(i * 2 + j) % 6], cover: null }))
      }));
  const turn = 360 / Math.max(1, seeds.length);
  const nodes: MapNode[] = seeds.map(({ id, title, type, cover }, i) => ({ id, title, type, cover, key: `s${id}`, ang: -90 + i * turn, par: -1, ...loose() }));
  seeds.forEach((s, i) => {
    const step = Math.min(34, (turn * 0.55) / Math.max(1, s.kids.length - 1));
    s.kids.forEach((k, j) =>
      nodes.push({ ...k, key: `p${k.id}`, ang: nodes[i].ang + (j - (s.kids.length - 1) / 2) * step, par: i, ...loose() })
    );
  });
  return nodes;
}

type P2 = [number, number];
type Curve = [P2, P2, P2];
/** load: stars joining up. in: covers growing out of them. out / skel / fill: the grey outline between two maps. */
type Phase = 'load' | 'in' | 'out' | 'skel' | 'fill' | 'map';

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const io = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const pop = (k: number) => (k <= 0 ? 0 : 1 + 2.4 * Math.pow(k - 1, 3) + 1.4 * Math.pow(k - 1, 2));
const at = ([a, b, c]: Curve, u: number): P2 =>
  [0, 1].map(i => (1 - u) ** 2 * a[i] + 2 * (1 - u) * u * b[i] + u * u * c[i]) as P2;
const LOOP = 9.4;

export function TasteMap({ picks, selectedId, loading, ratingCount, seedKinds, onSelect, onOpen }: {
  picks: ConstellationPick[];
  selectedId: number | null;
  /** long: the matches are being worked out again, stars and captions. quick: a grey outline while a saved map loads. */
  loading: 'long' | 'quick' | null;
  ratingCount: number | null;
  seedKinds?: MediaType[];
  onSelect: (pickId: number) => void;
  onOpen: (type: MediaType, id: number) => void;
}) {
  const reduced = useReducedMotion();
  const nodes = useMemo(() => layoutMap(picks, seedKinds), [picks, seedKinds]);
  const sel = nodes.findIndex(n => n.par >= 0 && n.id === selectedId);
  const real = picks.length > 0;

  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  /** What the drawing loop reads; React renders the covers, the loop moves them. */
  const live = useRef({ nodes, sel, ph: 'map' as Phase, t0: 0, from: 0, pickedAt: 0 });
  live.current.nodes = nodes;

  useEffect(() => {
    live.current.sel = sel;
    live.current.pickedAt = performance.now();
  }, [sel]);

  useEffect(() => {
    const l = live.current;
    const now = performance.now();
    const next: Phase =
      loading === 'long' ? 'load'
      : loading ? (l.ph === 'map' && real && l.t0 ? 'out' : 'skel')
      : reduced ? 'map'
      : l.ph === 'load' ? 'in'
      : 'fill';
    l.from = l.ph === 'load' ? ((now - l.t0) / 1000) % LOOP : 0;
    l.ph = next;
    l.t0 = now;
  // the picks arrive in the same render that ends the loading; later changes to them only move a cover or two
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, reduced]);

  useEffect(() => {
    const map = box.current;
    const c = canvas.current?.getContext('2d');
    if (!map || !canvas.current || !c) return;
    const cv = canvas.current;
    const began = performance.now();
    const M = { x: 0, y: 0, tx: 0, ty: 0 };
    let raf = 0;

    const move = (e: PointerEvent) => {
      const r = map.getBoundingClientRect();
      M.tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      M.ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
    };

    const draw = (now: number) => {
      const l = live.current;
      const N = l.nodes;
      const w = map.clientWidth;
      const h = map.clientHeight;
      const T = reduced ? 0 : (now - began) / 1000;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      if (!reduced) {
        M.x += (M.tx - M.x) * 0.05;
        M.y += (M.ty - M.y) * 0.05;
      }
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, w, h);
      const dot = (x: number, y: number, r: number, fill: string, alpha: number) => {
        if (alpha <= 0) return;
        c.globalAlpha = alpha;
        c.fillStyle = fill;
        c.beginPath();
        c.arc(x, y, r, 0, 6.29);
        c.fill();
      };
      for (const s of SKY)
        dot(
          s.x * (w + 40) - 20 - M.x * 14 * s.z, s.y * (h + 40) - 20 - M.y * 14 * s.z, s.r, '#F4EFEA',
          s.o * (s.tw ? 0.55 + 0.45 * Math.sin(T * 1.6 + s.p) : 1)
        );

      const you: P2 = [w / 2 + M.x * 5, h / 2 - 8 + M.y * 5];
      const pos = N.map((n): P2 => {
        const a = (n.ang * Math.PI) / 180;
        const [k, rx, ry] = n.par < 0 ? [10, w * 0.19, h * 0.235] : [18, Math.min(w * 0.41, 500), h * 0.405];
        return [
          w / 2 + Math.cos(a) * rx + Math.sin(T * 0.5 + n.ph) * 3.5 + M.x * k,
          h / 2 - 8 + Math.sin(a) * ry + Math.cos(T * 0.42 + n.ph) * 3.5 + M.y * k
        ];
      });
      const curves = N.map((n, i): Curve => {
        const a = n.par < 0 ? you : pos[n.par];
        const b = pos[i];
        return [a, [(a[0] + b[0]) / 2 - (b[1] - a[1]) * n.bend, (a[1] + b[1]) / 2 + (b[0] - a[0]) * n.bend], b];
      });
      const trace = ([a, b, e]: Curve) => {
        c.beginPath();
        c.moveTo(...a);
        c.quadraticCurveTo(...b, ...e);
        c.stroke();
      };
      /** The first part of a thread, as far as it has been drawn. */
      const part = (q: Curve, p: number): Curve => {
        const mix = (a: P2, b: P2): P2 => [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p];
        const m = mix(q[0], q[1]);
        return [q[0], m, mix(m, mix(q[1], q[2]))];
      };
      const threads = (alpha: (i: number) => number) => {
        c.strokeStyle = 'rgba(244,239,234,.2)';
        c.lineWidth = 1.5;
        curves.forEach((q, i) => {
          c.globalAlpha = alpha(i);
          if (c.globalAlpha > 0) trace(q);
        });
      };
      const els = map.querySelectorAll<HTMLElement>('[data-node]');
      const show = (i: number, z: number, op: number) => {
        const el = els[i];
        if (!el) return;
        el.style.transform = `translate(${pos[i][0]}px,${pos[i][1]}px) scale(${z})`;
        el.style.opacity = String(op);
        el.style.visibility = op <= 0 ? 'hidden' : 'visible';
      };

      const far = Math.hypot(w / 2, (h / 2) * 1.3);
      const dist = (p: P2) => Math.hypot(p[0] - you[0], (p[1] - you[1]) * 1.3);
      const t = (now - l.t0) / 1000;
      const ph = l.ph;
      let youZ = 1;

      if (ph === 'load' || ph === 'in') {
        const lt = reduced ? 7 : ph === 'in' ? l.from + t : t % LOOP;
        const go = ph === 'in' ? io(clamp(t / 0.5)) : 0;
        const fade = ph === 'in' ? 1 - io(clamp((t - 0.45) / 0.5)) : lt > 8 ? 1 - io((lt - 8) / 1.4) : 1;
        if (ph === 'load') map.dataset.s = String(reduced || lt < 2.6 || lt > 8.6 ? 0 : lt < 5 ? 1 : 2);
        const seeds = Math.max(1, N.filter(n => n.par < 0).length - 1);
        const plan = N.map((n, i) => {
          const r = n.ph / 6.28;
          const j = N.slice(0, i).filter(o => o.par === n.par).length;
          return n.par < 0
            ? { at: 0.5 + i * (1.6 / seeds) + r * 0.12, dur: 0.9 }
            : { at: 1.6 + n.par * (2.2 / seeds) + j * 0.28 + r * 0.25, dur: 1 + ((r * 7.3) % 1) * 0.3 };
        });
        c.lineCap = 'round';
        curves.forEach((q, i) => {
          const p = Math.max(io(clamp((lt - plan[i].at) / plan[i].dur)), go);
          if (p <= 0) return;
          const drawn = part(q, p);
          c.globalAlpha = fade;
          c.strokeStyle = 'rgba(243,236,230,.32)';
          c.lineWidth = 1.3;
          trace(drawn);
          if (p < 1) dot(...drawn[2], 2.4, '#F3ECE6', Math.sin(p * Math.PI) * 0.9 * fade);
        });
        N.forEach((n, i) => {
          const start = plan[i].at + plan[i].dur * 0.75;
          const k = Math.max(clamp((lt - start) / 0.6), go);
          const lit = Math.max(io(clamp((lt - start - plan[i].dur * 0.25) / 0.7)), go);
          const r = 1.7 + 3.4 * pop(k);
          dot(...pos[i], r, '#F3ECE6', (0.22 + 0.78 * io(k)) * (1 - lit) * fade);
          dot(...pos[i], r, MEDIUM_HEX[n.type], lit * fade);
          // each cover grows out of its own star, from the middle outwards
          const grow = ph === 'in' ? clamp((t - 0.3 - (dist(pos[i]) / far) * 0.5) / 0.42) : 0;
          show(i, pop(grow), clamp(grow * 3));
        });
        if (ph === 'in') threads(() => io(clamp((t - 0.45) / 0.5)));
        youZ = ph === 'in'
          ? 0.22 + 0.78 * io(clamp(t / 0.5))
          : 0.22 * (reduced ? 1 : io(clamp(t / 0.7)) * (lt > 8 ? 1 - io((lt - 8) / 1.4) : 1));
        if (ph === 'in' && t > 1.4) Object.assign(l, { ph: 'map', pickedAt: now });
      } else if (ph === 'map') {
        threads(() => 1);
        N.forEach((_, i) => show(i, 1, 1));
      } else {
        const wave = ((T * 300) % (far + 260)) - 110;
        const seen = N.map((_, i) =>
          ph === 'fill' ? io(clamp((t - (dist(pos[i]) / far) * 0.38) / 0.32)) : ph === 'out' ? 1 - io(clamp(t / 0.2)) : 0
        );
        threads(i => seen[i]);
        N.forEach((n, i) => {
          show(i, 0.96 + 0.04 * seen[i], seen[i]);
          const near = clamp(1 - Math.abs(dist(pos[i]) - wave) / 110);
          const grey = (1 - seen[i]) * (0.06 + (reduced ? 0 : 0.075 * near * near * (3 - 2 * near)));
          if (grey <= 0) return;
          const cw = n.par < 0 ? 66 : 54;
          const ch = (cw * 4) / 3;
          const [x, y] = pos[i];
          c.strokeStyle = '#F4EFEA';
          c.lineWidth = 1.3;
          c.globalAlpha = grey * 0.85;
          trace(curves[i]);
          const block = (bx: number, by: number, bw: number, bh: number, r: number, fill: string, alpha: number) => {
            c.globalAlpha = alpha;
            c.fillStyle = fill;
            c.beginPath();
            c.roundRect(bx, by, bw, bh, r);
            c.fill();
          };
          block(x - cw / 2, y - ch / 2, cw, ch, 5, '#0D0B0C', 1);
          block(x - cw / 2, y - ch / 2, cw, ch, 5, '#F4EFEA', grey);
          const lw = Math.min(118, n.title.length * 6.6 + 10);
          if (w > 760) block(x - lw / 2, y + ch / 2 + 9, lw, 13, 4, '#F4EFEA', grey);
        });
        if (ph === 'out' && t > 0.2) Object.assign(l, { ph: 'skel', t0: now });
        if (ph === 'fill' && t > 0.72) Object.assign(l, { ph: 'map', pickedAt: now });
      }

      // the way from You to the picked title, in their colours, with a spark running along it
      const pick = N[l.sel];
      if (l.ph === 'map' && pick) {
        const e = reduced ? 1 : clamp((now - l.pickedAt) / 760);
        const legs: [Curve, string, number][] = [
          [curves[pick.par], MEDIUM_HEX[N[pick.par].type], io(clamp(e * 2))],
          [curves[l.sel], MEDIUM_HEX[pick.type], io(clamp(e * 2 - 1))]
        ];
        c.lineCap = 'round';
        c.lineWidth = 3;
        c.globalAlpha = 1;
        for (const [q, colour, k] of legs) {
          if (k <= 0) continue;
          c.strokeStyle = colour;
          trace(part(q, k));
        }
        if (!reduced) {
          const cycle = (((now - l.pickedAt - 760) / 3200) % 1) * 2;
          const leg = e < 1 ? Number(e >= 0.5) : Number(cycle >= 1);
          dot(...at(legs[leg][0], e < 1 ? legs[leg][2] : io(cycle % 1)), 5, '#F4EFEA', 1);
        }
      }
      c.globalAlpha = 1;

      const y = map.querySelector<HTMLElement>('[data-you]')!;
      y.style.transform = `translate(${you[0]}px,${you[1]}px) scale(${youZ})`;
      y.style.color = youZ < 0.6 ? 'transparent' : '';
      raf = 0;
      if (!reduced && !document.hidden) raf = requestAnimationFrame(draw);
    };

    const again = () => {
      if (!raf && !document.hidden) raf = requestAnimationFrame(draw);
    };
    again();
    const ro = new ResizeObserver(again);
    ro.observe(map);
    map.addEventListener('pointermove', move);
    document.addEventListener('visibilitychange', again);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      map.removeEventListener('pointermove', move);
      document.removeEventListener('visibilitychange', again);
    };
  // with motion off nothing loops, so each change draws its own frame
  }, [reduced, ...(reduced ? [nodes, sel, loading] : [null, null, null])]);

  const captions = [
    ratingCount ? `Reading your ${ratingCount} ${ratingCount === 1 ? 'rating' : 'ratings'}…` : 'Reading your ratings…',
    'Finding shared themes…',
    'Drawing threads…'
  ];
  const path = sel >= 0 ? [sel, nodes[sel].par] : [];

  return (
    <div ref={box} className="tmap" data-ph={loading ?? 'map'} data-s="0" aria-busy={!!loading || undefined}>
      <canvas ref={canvas} aria-hidden="true" />
      <span data-you className="tmap-you">You</span>
      {loading === 'quick' && <div className="tmap-bar" role="status" aria-label="Updating your map"><i /></div>}
      {loading === 'long' && (
        <div className="tmap-cap" role="status" aria-label="Drawing your map">
          <span>{captions.map(l => <b key={l}>{l}</b>)}</span>
          <span aria-hidden="true"><i /><i /><i /></span>
        </div>
      )}
      {nodes.map((n, i) => {
        const seed = n.par < 0;
        const on = i === sel;
        const mine = seed ? picks.filter(p => p.seedId === n.id) : [];
        return (
          <button
            key={n.key}
            type="button"
            data-node={n.id}
            data-lit={path.includes(i)}
            aria-pressed={seed ? undefined : on}
            tabIndex={real && !loading ? 0 : -1}
            aria-hidden={!real || !!loading || undefined}
            aria-label={`${n.title}, ${MEDIUM_NAME[n.type].toLowerCase()}${seed ? ' you like' : ''}`}
            onClick={() => {
              // a second press opens it, so the keyboard can get there too
              if (on || (seed && path.includes(i))) onOpen(n.type, n.id);
              else onSelect(seed ? mine[0].pickId : n.id);
            }}
            className="tmap-node"
            style={{ marginTop: seed ? -44 : -36 }}
          >
            <Cover
              src={n.cover}
              alt={n.title}
              className={`${seed ? 'h-22 w-16.5' : 'h-18 w-13.5'} rounded-[5px]`}
              style={on ? { boxShadow: `0 0 0 3px ${MEDIUM_HEX[n.type]}` } : undefined}
            />
            <span>{n.title}</span>
          </button>
        );
      })}
    </div>
  );
}
