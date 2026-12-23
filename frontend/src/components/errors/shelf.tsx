/**
 * The living shelf every error page stands on: spines packed out from a gap to both
 * edges of the window. Each page picks its scene and its phase; how the books behave
 * in each lives in index.css under `.es`.
 */
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { cachedLibrary } from '@/features/library/api';

export type Scene = '404' | '500' | '429' | '503' | 'private' | 'offline' | 'update' | 'suspended';
/** Width of the gap in the middle, where the scene plays. */
const GAP: Record<Scene, number> = { 404: 560, 500: 560, 429: 380, 503: 340, private: 440, offline: 370, update: 164, suspended: 460 };

type Kind = 'game' | 'movie' | 'book';
/** Signed out or a new account: there is no library to take titles from. */
const STOCK: [string, Kind][] = [
  ...['Hades', 'Portal 2', 'Celeste', 'Hollow Knight', 'Outer Wilds', 'Prey', 'Soma', 'Factorio', 'Dishonored 2', 'Pentiment', 'Subnautica', 'Darkwood', 'Dying Light', 'The Witness'].map(t => [t, 'game'] as [string, Kind]),
  ...['Arrival', 'Parasite', 'Drive', 'Her', 'Interstellar', 'Tenet', 'Stalker', 'Knives Out', 'The Prestige', 'Isle of Dogs', 'Children of Men', 'Seven Samurai', 'Snowpiercer'].map(t => [t, 'movie'] as [string, Kind]),
  ...['Dune', 'The Road', 'Piranesi', 'Hyperion', 'Neuromancer', 'Solaris', 'Red Rising', 'Mistborn', 'House of Leaves', 'Swan Song', 'Station Eleven', 'Project Hail Mary', 'The Stranger'].map(t => [t, 'book'] as [string, Kind])
];
const TINTS = ['#24485a', '#5a2d1c', '#3c2a52', '#264a30', '#561f26', '#2b3a52', '#57492f', '#38363b', '#1f4f4c', '#5c3a1b', '#26335a', '#5a5a50'];

type Spine = { title: string; kind: Kind | 'bouncer'; face: 'eyes' | 'blind' | 'brow' | null; lean: '' | 'true' | 'two' | 'bnc'; style: CSSProperties };

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const SIN = Math.sin((17 * Math.PI) / 180), COS = Math.cos((17 * Math.PI) / 180);

function pack(k: Scene): Spine[] {
  const mine = cachedLibrary().filter(i => i.title.length < 26).map(i => [i.title, i.type] as [string, Kind]);
  const pool = [...new Map([...mine, ...STOCK])].map(t => [Math.random(), t] as const).sort((a, b) => a[0] - b[0]).slice(0, 90).map(x => x[1]);
  // out to the edge of the screen, so making the window bigger never shows a bare board
  const reach = Math.max(screen.width, innerWidth) / 2 / 0.7;
  const out: Spine[] = [];
  let next = 0;

  const book = () => {
    const [title, kind] = pool[next++ % pool.length];
    const h = hash(title);
    const w = kind === 'book' ? 38 + (h % 20) : kind === 'movie' ? 38 : 52 + (h % 8);
    const height = kind === 'book' ? 246 + ((h >>> 5) % 66) : kind === 'movie' ? 278 : 300 + ((h >>> 5) % 22);
    return { title, kind, w, height, bg: TINTS[h % TINTS.length] };
  };
  const face = (i: number): Spine['face'] =>
    k === '404' && i < 3 ? (i === 1 ? null : 'blind')
    : (i * 7 + Math.floor(Math.random() * 3)) % 5 < 2 ? (k === '404' ? 'blind' : 'eyes') : null;
  const put = (b: ReturnType<typeof book> | { title: ''; kind: 'bouncer'; w: number; height: number; bg: string }, left: number, side: number, i: number, lean: Spine['lean'], f: Spine['face'], tx = 0) =>
    out.push({
      title: b.title, kind: b.kind, face: f, lean,
      style: {
        left: `calc(50% + ${left.toFixed(1)}px)`, width: b.w, height: b.height, background: b.bg,
        '--ac': 'rgba(255,255,255,.4)', '--i': i, '--s': side, '--w': b.w, '--r': Math.random().toFixed(2), '--tx': tx.toFixed(1),
        '--po': (k === '404' ? side > 0 : side < 0) ? '0%' : '100%'
      } as CSSProperties
    });

  for (const side of [-1, 1]) {
    let x = (side * GAP[k]) / 2;
    let i = 0;
    if (side > 0 && k === 'private') {
      put({ title: '', kind: 'bouncer', w: 92, height: 384, bg: '#2a2326' }, x, 1, 0, 'bnc', 'brow');
      x += 96;
      i = 1;
    }
    // the five either side of a 500 fall like dominoes, so they need room to lie in
    const falling = k === '500' ? 5 : 0;
    const run: [ReturnType<typeof book>, number, number][] = [];
    while (Math.abs(x) < reach) {
      const b = book();
      if (falling && i === falling) b.height = 324;
      const left = side > 0 ? x : x - b.w;
      if (i < falling) run.push([b, left, i]);
      else put(b, left, side, i, k === '404' && i === 0 ? 'true' : k === '404' && i === 1 ? 'two' : '', face(i));
      x += side * (b.w + 2);
      i++;
      if (falling && i === falling) {
        x += side * (b.height * SIN + 6);
        let shift = 0;
        for (const [fb, at, n] of run.reverse()) {
          put(fb, at, side, n, 'true', n % 2 ? null : 'eyes', -side * shift);
          shift += fb.w / COS - fb.w;
        }
      }
    }
  }
  return out;
}

export const Mug = ({ face }: { face: 'eyes' | 'blind' | 'brow' }) => (
  <span className="es-mug" data-f={face}><i><b /></i><i><b /></i></span>
);

/** Every pupil follows the pointer. Written straight to the elements: moving the mouse re-renders nothing. */
function useGaze() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const move = (e: PointerEvent) => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const eyes = [...(ref.current?.querySelectorAll<HTMLElement>('.es-mug i') ?? [])].map(el => [el, el.getBoundingClientRect()] as const);
        for (const [el, r] of eyes) {
          const dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2;
          const d = Math.hypot(dx, dy) || 1, m = Math.min(3.2, d / 20);
          (el.firstElementChild as HTMLElement).style.transform = `translate(${((dx / d) * m).toFixed(1)}px,${((dy / d) * m).toFixed(1)}px)`;
        }
      });
    };
    addEventListener('pointermove', move);
    return () => {
      removeEventListener('pointermove', move);
      cancelAnimationFrame(frame);
    };
  }, []);
  return ref;
}

export function Shelf({ scene, phase = '', children }: { scene: Scene; phase?: '' | 'down' | 'ok' | 'wake' | 'open'; /** What stands in the gap. */ children?: ReactNode }) {
  const [books] = useState(() => pack(scene));
  const ref = useGaze();
  return (
    <div ref={ref} aria-hidden className="es" data-k={scene} data-p={phase}>
      <div className="es-row">
        {books.map((b, n) => (
          <div key={n} className="es-bk" data-l={b.lean} data-m={b.kind} style={b.style}>
            {b.face && <Mug face={b.face} />}
            <span className="es-t text-white" style={{ top: b.face ? 56 : 24, lineHeight: `${b.style.width}px`, fontSize: Number(b.style.width) > 44 ? 18 : 15 }}>{b.title}</span>
          </div>
        ))}
        <div className="es-gap" style={{ left: `calc(50% - ${GAP[scene] / 2}px)`, width: GAP[scene] }}>{children}</div>
      </div>
      <div className="es-board" />
    </div>
  );
}

export const Digits = ({ n }: { n: string }) => <span className="es-num">{[...n].map((d, i) => <b key={i}>{d}</b>)}</span>;

/** Red velvet rope between two brass posts, across the bottom of the gap. */
export const Rope = () => (
  <svg className="es-rope" viewBox="0 0 400 170" preserveAspectRatio="none">
    <path className="es-cord" d="M22 34Q200 150 378 34" fill="none" stroke="#C94A4A" strokeWidth="9" strokeLinecap="round" />
    <path d="M16 30h12v140H16zM372 30h12v140h-12z" fill="#C9A26B" />
    <circle cx="22" cy="24" r="13" fill="#E2C48A" /><circle cx="378" cy="24" r="13" fill="#E2C48A" />
  </svg>
);

/** The old set that has lost its signal. */
export function Snow({ ok }: { ok: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current?.getContext('2d');
    if (!c || ok) return;
    const img = c.createImageData(130, 84);
    const draw = () => {
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() < 0.5 ? 10 : 40 + Math.random() * 190;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      c.putImageData(img, 0, 0);
    };
    draw();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(draw, 70);
    return () => clearInterval(t);
  }, [ok]);
  return (
    <div className="es-tv">
      <svg viewBox="0 0 250 90">
        <path d="M125 88L62 8M125 88L196 18" stroke="#8E857C" strokeWidth="5" strokeLinecap="round" />
        <circle cx="62" cy="8" r="7" fill="#FF7171" /><circle cx="196" cy="18" r="7" fill="#FF7171" />
      </svg>
      <div><span><canvas ref={canvas} width="130" height="84" /><b className="font-mono">{ok ? 'SIGNAL' : 'NO SIGNAL'}</b></span><i /><i /></div>
    </div>
  );
}
