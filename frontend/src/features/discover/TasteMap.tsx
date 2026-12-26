import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Cover } from '@/components/controls';
import { useCovered } from '@/app/layout/openAdd';
import { useReducedMotion } from '@/components/motion';
import type { MediaType } from '@/features/library/labels';
import { MEDIUM_HEX, MEDIUM_NAME } from './api';
import type { ConstellationPick } from './api';
import { titled } from '@/features/library/menuTag';
import { NEXT_ID } from './hub';
import type { HubSeed } from './hub';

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
  /** Seen from one title: the one in the middle, and the next part of its series. */
  hub?: boolean;
  next?: boolean;
  part?: ConstellationPick['part'];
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
export function layoutMap(picks: readonly ConstellationPick[], kinds: readonly MediaType[] = PLACEHOLDER, own = false): MapNode[] {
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
  // a map from chosen titles has more matches on fewer titles: wider fans, turned so that no cover lies on another or on a name
  const from = own ? ({ 2: 0, 4: -45, 5: 90 }[seeds.length] ?? -90) : -90;
  const fan = seeds.length < 4 ? 30 : seeds.length === 4 ? 25 : 32;
  const nodes: MapNode[] = seeds.map(({ id, title, type, cover }, i) => ({ id, title, type, cover, key: `s${id}`, ang: from + i * turn, par: -1, ...loose() }));
  seeds.forEach((s, i) => {
    const step = own ? fan : Math.min(34, (turn * 0.55) / Math.max(1, s.kids.length - 1));
    s.kids.forEach((k, j) =>
      nodes.push({ ...k, key: `p${k.id}`, ang: nodes[i].ang + (j - (s.kids.length - 1) / 2) * step, par: i, ...loose() })
    );
  });
  return nodes;
}

/** One title in the middle and its picks in a ring, clockwise from the top. */
export function layoutHub(seed: HubSeed, picks: readonly ConstellationPick[]): MapNode[] {
  const loose = (i: number) => ({ ph: (i * 1.7) % 6.28, bend: (i % 2 ? -1 : 1) * 0.09 });
  return [
    // the same keys as on the big map, so a cover on both glides from one to the other
    { id: seed.id, title: seed.title, type: seed.type, cover: seed.cover, key: `s${seed.id}`, ang: 0, par: -1, hub: true, ...loose(0) },
    ...picks.map((p, i): MapNode => ({
      id: p.pickId, title: p.pickTitle, type: p.pickType, cover: p.pickCover,
      key: p.pickId === NEXT_ID ? `n${p.pickTitle}` : `p${p.pickId}`,
      ang: -90 + (i * 360) / picks.length, par: 0, next: p.pickId === NEXT_ID, part: p.part, ...loose(i + 1)
    }))
  ];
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
/** How long covers take to change places between two maps. */
const SWAP = 1250;
type Swap = { t0: number; from: Map<string, [number, number, number]>; into: boolean; same: boolean };
const widthOf = (n: MapNode, hubW: number) => (n.hub ? hubW : n.next || n.par < 0 ? 66 : 54);
const hubWidth = () => (window.innerWidth < 1180 ? 84 : 104);

export function TasteMap({ picks, hub = null, own = false, fromPicks = false, busy = false, selectedId, loading, ratingCount, seedKinds, onSelect, onHub, onOpen }: {
  picks: ConstellationPick[];
  /** The title in the middle, or null for the whole map. */
  hub?: HubSeed | null;
  /** Drawn from chosen titles, not from your best rated. */
  own?: boolean;
  /** The map on its way will be. */
  fromPicks?: boolean;
  /** The picks round a title are on their way. */
  busy?: boolean;
  selectedId: number | null;
  /** long: the matches are being worked out again, stars and captions. quick: a grey outline while a saved map loads. */
  loading: 'long' | 'quick' | null;
  ratingCount: number | null;
  seedKinds?: MediaType[];
  onSelect: (pickId: number) => void;
  /** One of your own titles was pressed on the big map. */
  onHub: (seedId: number) => void;
  onOpen: (type: MediaType, id: number) => void;
}) {
  const reduced = useReducedMotion();
  const covered = useCovered();
  const rest = useRef(covered);
  const wake = useRef(() => {});
  const nodes = useMemo(() => (hub ? layoutHub(hub, picks) : layoutMap(picks, seedKinds, own)), [hub, picks, seedKinds, own]);
  const sel = nodes.findIndex(n => n.par >= 0 && n.id === selectedId);
  const real = picks.length > 0;

  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  /** What the drawing loop reads; React renders the covers, the loop moves them. */
  const live = useRef({
    nodes, sel, hub: null as number | null, ph: 'map' as Phase, t0: 0, from: 0, pickedAt: 0,
    at: new Map<string, [number, number, number]>(), els: new Map<string, HTMLElement>(), swap: null as Swap | null
  });
  live.current.nodes = nodes;
  const hubId = hub?.id ?? null;
  const hubW = hubWidth();

  // The map changed under the same covers: what stays glides, what left fades out where it was, the rest grows in.
  useLayoutEffect(() => {
    const l = live.current;
    const map = box.current;
    if (!map) return;
    const els = new Map([...map.querySelectorAll<HTMLElement>('[data-key]')].map(el => [el.dataset.key!, el]));
    const moved = els.size !== l.els.size || [...els.keys()].some(k => !l.els.has(k)) || l.hub !== hubId;
    if (moved && !reduced && !loading && l.ph === 'map' && l.at.size) {
      l.swap = { t0: performance.now(), from: new Map(l.at), into: hubId !== null, same: l.hub === hubId };
      for (const [k, el] of l.els) {
        const p = l.at.get(k);
        if (els.has(k) || !p) continue;
        const ghost = el.cloneNode(true) as HTMLElement;
        for (const a of ['data-node', 'data-key']) ghost.removeAttribute(a);
        ghost.setAttribute('aria-hidden', 'true');
        ghost.tabIndex = -1;
        ghost.style.pointerEvents = 'none';
        map.append(ghost);
        const to = `translate(${p[0]}px,${p[1]}px)`;
        const run = ghost.animate(
          [{ transform: to, opacity: 1 }, { transform: `${to} scale(${hubId !== null ? 0.9 : 0.4})`, opacity: 0 }],
          { duration: 300, easing: 'ease-in', fill: 'forwards' }
        );
        run.onfinish = run.oncancel = () => ghost.remove();
      }
    }
    l.els = els;
    l.hub = hubId;
  }, [nodes, hubId, reduced, loading]);

  useEffect(() => {
    live.current.sel = sel;
    // into another map the thread waits until the covers have arrived
    const s = live.current.swap;
    live.current.pickedAt = performance.now() + (s && !s.same && performance.now() - s.t0 < 100 ? 620 : 0);
  }, [sel, hubId]);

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
      const middle = !!N[0]?.hub;
      const hw = hubWidth();
      if (middle)
        N.forEach((n, i) => {
          const a = (n.ang * Math.PI) / 180;
          const x = n.hub ? 0 : Math.cos(a) * Math.min(w * 0.37, 430);
          const y = n.hub ? 0 : Math.sin(a) * h * (w < 760 ? 0.34 : 0.36) + 8;
          const [k, drift] = n.hub ? [8, 0] : [18, 3.5];
          pos[i] = [
            w / 2 + x + Math.sin(T * 0.5 + n.ph) * drift + M.x * k,
            h / 2 - 8 + y + Math.cos(T * 0.42 + n.ph) * drift + M.y * k
          ];
          // the title sits above a cover up here, so it needs room under the edge and the back button
          if (n.next) pos[i][1] = Math.max(pos[i][1], w < 760 ? 76 : 116);
          else if (w >= 760 && !n.hub) pos[i][1] = Math.max(pos[i][1], 142);
        });

      // where each cover is while two maps change places: its size, how solid it is, and its thread
      if (l.swap && (reduced || l.ph !== 'map' || now - l.swap.t0 > SWAP)) l.swap = null;
      const S = l.swap;
      const ms = S ? now - S.t0 : 0;
      const calm = S && !S.same ? io(clamp(ms / 620)) : 1;
      const home = [...pos];
      const moving = S && N.map((n, i): [number, number, number] => {
        const f = S.from.get(n.key);
        const size = widthOf(n, hw);
        const e = f ? io(clamp((ms - (n.hub ? 0 : 60)) / 620)) : 1 - Math.pow(1 - clamp((ms - 230 - (i % 10) * 38) / 520), 3);
        const c: P2 = [w / 2, h / 2 - 8];
        // new picks come out of the title in the middle, and the big map closes in from outside
        const s = f ?? (S.into ? (S.same ? home[i] : pos[0]) : S.same ? home[i] : [c[0] + (home[i][0] - c[0]) * 1.18, c[1] + (home[i][1] - c[1]) * 1.18]);
        pos[i] = [s[0] + (home[i][0] - s[0]) * e, s[1] + (home[i][1] - s[1]) * e];
        const z = f ? f[2] / size : 0.35;
        return [z + (1 - z) * e, f ? 1 : clamp(e * 2), f ? calm : e];
      });
      l.at = new Map(N.map((n, i) => [n.key, [pos[i][0], pos[i][1], widthOf(n, hw) * (moving ? moving[i][0] : 1)]]));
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
        threads(i => (N[i].hub ? 0 : moving ? moving[i][2] : 1));
        N.forEach((_, i) => show(i, moving ? moving[i][0] : 1, moving ? moving[i][1] : 1));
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
        // from the title in the middle there is only the one leg
        const legs: [Curve, string, number][] = middle
          ? [[curves[l.sel], MEDIUM_HEX[pick.type], io(e)]]
          : [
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
        if (!reduced && now >= l.pickedAt) {
          const cycle = (((now - l.pickedAt - 760) / 3200) % 1) * 2;
          const leg = middle ? 0 : e < 1 ? Number(e >= 0.5) : Number(cycle >= 1);
          dot(...at(legs[leg][0], e < 1 ? legs[leg][2] : io(cycle % 1)), 5, '#F4EFEA', 1);
        }
      }
      c.globalAlpha = 1;

      const y = map.querySelector<HTMLElement>('[data-you]')!;
      const there = middle ? (S && !S.same ? 1 - calm : 0) : S && !S.same ? calm : 1;
      y.style.transform = `translate(${you[0]}px,${you[1]}px) scale(${youZ * there})`;
      y.style.color = youZ < 0.6 ? 'transparent' : '';
      raf = 0;
      if (!reduced && !document.hidden && !rest.current) raf = requestAnimationFrame(draw);
    };

    const again = () => {
      if (!raf && !document.hidden) raf = requestAnimationFrame(draw);
    };
    wake.current = again;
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

  // the search is over the map: nobody sees it move
  useEffect(() => {
    rest.current = covered;
    if (!covered) wake.current();
  }, [covered]);

  const captions = [
    fromPicks ? 'Starting from what you picked…' : ratingCount ? `Reading your ${ratingCount} ${ratingCount === 1 ? 'rating' : 'ratings'}…` : 'Reading your ratings…',
    'Finding shared themes…',
    'Drawing threads…'
  ];
  const path = sel >= 0 ? [sel, nodes[sel].par] : [];

  return (
    <div ref={box} className="tmap" data-hub={hub ? '' : undefined} data-ph={loading ?? 'map'} data-s="0" aria-busy={!!loading || undefined}>
      <canvas ref={canvas} aria-hidden="true" />
      <span data-you className="tmap-you">You</span>
      {(loading === 'quick' || busy) && <div className="tmap-bar" role="status" aria-label="Updating your map"><i /></div>}
      {loading === 'long' && (
        <div className="tmap-cap" role="status" aria-label="Drawing your map">
          <span>{captions.map(l => <b key={l}>{l}</b>)}</span>
          <span aria-hidden="true"><i /><i /><i /></span>
        </div>
      )}
      {nodes.map((n, i) => {
        const seed = n.par < 0;
        const on = i === sel;
        const width = widthOf(n, hubW);
        return (
          <button
            key={n.key}
            {...(real && titled({ ...n, mediaId: n.id, ...n.part }))}
            type="button"
            data-node={n.id}
            data-key={n.key}
            data-lit={path.includes(i) || !!n.hub}
            data-seed={seed || undefined}
            // above the cover in the upper part, so the threads don't run through the words
            data-up={(hub && !seed && Math.sin((n.ang * Math.PI) / 180) < -0.3) || undefined}
            aria-pressed={seed ? undefined : on}
            tabIndex={real && !loading ? 0 : -1}
            aria-hidden={!real || !!loading || undefined}
            aria-label={`${n.title}, ${MEDIUM_NAME[n.type].toLowerCase()}${n.hub ? ', open details' : seed ? ' you like, show its picks' : n.next ? ', next in the series' : ''}`}
            onClick={() => {
              // a quick second click must not land on whatever just arrived under the pointer
              const s = live.current.swap;
              if (s && !s.same) return;
              if (seed && !n.hub) onHub(n.id);
              // a second press opens a pick, so the keyboard can get there too
              else if (on || n.hub) onOpen(n.type, n.id);
              else onSelect(n.id);
            }}
            className="tmap-node"
            style={{ marginTop: (-width * 2) / 3 }}
          >
            <Cover
              src={n.cover}
              alt={n.title}
              className="aspect-3/4 rounded-[5px]"
              style={{ width, boxShadow: on ? `0 0 0 3px ${MEDIUM_HEX[n.type]}` : undefined }}
            />
            <span className="tmap-label">
              {n.next && <em>Next in the series</em>}
              <span>{n.title}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
