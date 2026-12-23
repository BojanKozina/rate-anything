import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { closeAdd, openAdd } from '@/app/layout/openAdd';
import { Cover } from '@/components/controls';
import { useReducedMotion } from '@/components/motion';
import { useDialog } from '@/components/overlay';
import { cachedLibrary, fetchLibrary, libraryOwner, onLibraryChange } from '@/features/library/api';
import { lovedOf } from '@/features/library/love';
import { CORAL, EDGE } from '@/features/media/parts';
import { Toast } from '@/features/notifications/parts';
import { scroller } from '@/features/home/widgets/dragIn';
import { DESC, NAMES } from '@/features/home/widgets/layout';
import type { Kind } from '@/features/home/widgets/layout';
import { PANEL } from '@/features/profile/safetyUi';
import { supabase } from '@/lib/supabaseClient';
import { moveDemo } from './demo';
import type { Box } from './demo';
import { stage, stepTo, stepsFor } from './steps';
import type { Step } from './steps';

/** The title bar stays free: the window can always be moved and closed. */
const BAR = 28;
/** How long the thing being pointed at may be missing before the tour gives up. */
const MISSING_MS = 1600;
const LOADING_MS = 15_000;
const FIRST = [
  ['Hades', 'https://images.igdb.com/igdb/image/upload/t_cover_big/co39vc.jpg'],
  ['Arrival', 'https://image.tmdb.org/t/p/w342/pEzNVQfdzYDzVK0XqxERIw2x2se.jpg'],
  ['Red Rising', 'https://assets.hardcover.app/editions/26096001/3897005112280259.jpg']
] as const;

const B = 'inline-flex h-8.5 cursor-pointer items-center rounded-control border px-3.5 text-[13px] font-bold transition-colors focus-visible:outline-[#1c1716]!';
const loved = () => lovedOf(cachedLibrary()).length;
const find = (name: string) =>
  [...document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)].find(e => e.getClientRects().length) ?? null;

type State =
  | { m: 'hi' | 'end' }
  | { m: 'go'; steps: Step[]; i: number }
  /** Stopped: the message, and where Resume goes back to. */
  | { m: 'off'; steps?: Step[]; i?: number };

/** A walk through the real pages, one hole in the dark at a time. */
export default function Tour({ welcome, onDone }: { welcome: boolean; onDone: () => void }) {
  const navigate = useNavigate();
  const [st, setSt] = useState<State | null>(welcome ? { m: 'hi' } : null);
  /** Started by someone with a library, from Settings: it ends there too. */
  const own = useRef(false);

  const begin = useCallback(async () => {
    const uid = (await supabase.auth.getSession()).data.session?.user.id;
    if (uid) await fetchLibrary(uid).catch(() => {});
    own.current = cachedLibrary().length > 0;
    setSt({ m: 'go', steps: stepsFor(loved()), i: 0 });
  }, []);
  useEffect(() => {
    if (!welcome) void begin();
  }, [welcome, begin]);

  // the message goes by itself, and the tour with it
  const over = st?.m === 'off';
  useEffect(() => {
    if (!over) return;
    const t = setTimeout(onDone, 6000);
    return () => clearTimeout(t);
  }, [over, onDone]);

  if (!st) return null;
  if (st.m === 'off') {
    const { steps, i } = st;
    return createPortal(
      <Toast
        text={steps ? 'Tour stopped. Find it in Settings' : 'You can find the tour in Settings'}
        action="Resume"
        onUndo={steps && (() => setSt({ m: 'go', steps, i: i! }))}
        onClose={onDone}
      />,
      document.body
    );
  }
  if (st.m === 'go')
    return (
      <Walk
        steps={st.steps}
        i={st.i}
        onStep={i => setSt({ ...st, i })}
        onStop={() => setSt({ m: 'off', steps: st.steps, i: st.i })}
        onEnd={() => {
          navigate('/home', { state: { page: 0 }, replace: true });
          setSt({ m: 'end' });
        }}
      />
    );

  const n = cachedLibrary().length;
  const mine = lovedOf(cachedLibrary()).slice(-3).map(x => [x.title, x.cover] as const);
  return st.m === 'hi' ? (
    <Card
      covers={FIRST}
      title={<Name before="Welcome" />}
      body="One place to rate the games you play, the movies you watch and the books you read. Want a quick look around?"
      yes={['Show me around', () => void begin()]}
      no={['Not now', () => setSt({ m: 'off' })]}
    />
  ) : own.current ? (
    <Card covers={mine} title="You’re all set" body="The tour stays in Settings, under About, if you want it again."
      yes={['Done', () => { onDone(); navigate('/settings/about'); }]} close={onDone} />
  ) : (
    <Card covers={mine} title="You’re all set" body={`${n} ${n === 1 ? 'title' : 'titles'} in already. What did you finish last?`}
      yes={['Add something', () => { onDone(); openAdd(); }]} no={['Go to Home', onDone]} />
  );
}

function Name({ before }: { before: string }) {
  const [name, setName] = useState('');
  useEffect(() => {
    void supabase.from('profiles').select('username').eq('id', libraryOwner()).maybeSingle<{ username: string }>()
      .then(({ data }) => setName(data?.username ?? ''));
  }, []);
  return <>{before}{name && `, ${name}`}</>;
}

/** The welcome and the goodbye. */
function Card({ covers, title, body, yes, no, close }: {
  covers: readonly (readonly [string, string | null])[];
  title: React.ReactNode;
  body: string;
  yes: [string, () => void];
  no?: [string, () => void];
  close?: () => void;
}) {
  const panel = useDialog(true, no?.[1] ?? close ?? yes[1]);
  return createPortal(
    <div className="fixed inset-x-0 bottom-0 top-7 z-140 flex items-center justify-center p-6">
      <div aria-hidden className="absolute inset-0 bg-[rgba(9,7,8,.74)]" />
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="tour-title" className={`${PANEL} w-130 items-start gap-0! px-10! pb-8.5! pt-9!`}>
        <div aria-hidden className="mb-6.5 flex gap-3">
          {covers.map(([t, src], i) => (
            <Cover key={t} src={src} alt={t} className="h-31 w-23.25 rounded-md motion-safe:animate-[tourCover_.6s_cubic-bezier(.22,.9,.24,1)_backwards]" style={{ animationDelay: `${i * 0.08}s` }} />
          ))}
        </div>
        <h2 id="tour-title" className="text-[40px] font-bold leading-[1.05] tracking-[-0.035em] [overflow-wrap:anywhere]">{title}</h2>
        <p className="mb-2 mt-3.5 text-[17px] leading-normal text-ink/80">{body}</p>
        <div className="mt-4.5 flex gap-2">
          <button type="button" onClick={yes[1]} className={CORAL}>{yes[0]}</button>
          {no && <button type="button" onClick={no[1]} className={EDGE}>{no[0]}</button>}
        </div>
      </div>
    </div>,
    document.body
  );
}

function Walk({ steps, i, onStep, onStop, onEnd }: {
  steps: Step[];
  i: number;
  onStep: (i: number) => void;
  onStop: () => void;
  onEnd: () => void;
}) {
  const step = steps[i];
  const { key } = step;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const reduced = useReducedMotion();
  const overlay = useRef<HTMLDivElement>(null);
  const block = useRef<HTMLDivElement>(null);
  const hole = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  /** The widget being named while Home goes by. */
  const [naming, setNaming] = useState<Kind | null>(null);
  const [scrolled, setScrolled] = useState(false);
  /** The demonstration is over and the grid is theirs. */
  const [theirs, setTheirs] = useState(false);
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState(loved);
  useEffect(() => onLibraryChange(() => setPicked(loved())), []);
  /** Kept from the last look at Home: the grid is gone by the time Back is pressed on the next page. */
  const narrow = useRef(false);

  const go = useCallback((by: 1 | -1) => {
    const to = stepTo(steps, i, by, narrow.current);
    if (to >= steps.length) onEnd();
    else if (to !== i) onStep(to);
  }, [steps, i, onStep, onEnd]);
  const doing = useRef({ go, onStop });
  doing.current = { go, onStop };

  // ------------------------------------------------------------ to the step's page
  const here = useRef(pathname);
  here.current = pathname;
  const first = useRef(true);
  useLayoutEffect(() => {
    // one entry in the history for the whole tour
    navigate(step.path, { replace: !first.current || here.current === '/home', state: step.page === undefined ? null : { page: step.page } });
    first.current = false;
    if (key === 'pick') openAdd(null, '', true);
    else closeAdd();
    setNaming(null);
    setScrolled(false);
    setTheirs(false);
    if (key !== 'pick') requestAnimationFrame(() => card.current?.querySelector<HTMLElement>('[data-next]')?.focus({ preventScroll: true }));
  }, [step, key, navigate]);
  useEffect(() => () => void closeAdd(), []);

  // ------------------------------------------------------------ where everything is drawn
  /** Page pixels, in the overlay's own: the app can be zoomed. */
  const box = useCallback((el: Element): Box => {
    const o = overlay.current!.getBoundingClientRect();
    const z = o.width / overlay.current!.offsetWidth || 1;
    const r = el.getBoundingClientRect();
    return { x: (r.left - o.left) / z, y: (r.top - o.top) / z, w: r.width / z, h: r.height / z };
  }, []);
  const setRing = useCallback((b: Box | null) => {
    const el = ring.current;
    if (!el) return;
    el.style.opacity = b ? '1' : '0';
    if (b) Object.assign(el.style, { transform: `translate(${b.x}px,${b.y}px)`, width: `${b.w}px`, height: `${b.h}px` });
  }, []);

  const handsOff = useRef(false);
  useEffect(() => {
    handsOff.current = scrolled;
  }, [scrolled]);
  const mayTouch = step.play || (key === 'move' && theirs);

  useEffect(() => {
    let raf = 0;
    let gone = 0;
    let seen = 0;
    let at: number[] | null = null;
    let ringAt: number[] | null = null;
    let t0 = 0;
    let left = false;
    let named: Kind | null = null;
    const whole = key === 'home' || key === 'move';
    setRing(null);

    /** Home goes by from top to bottom, a ring on each widget in turn. */
    const pan = (now: number, grid: HTMLElement) => {
      const page = scroller(grid);
      const tiles = [...grid.querySelectorAll<HTMLElement>('[data-tile]')]
        .map(el => ({ el, r: box(el) }))
        .sort((a, b) => a.r.y - b.r.y || a.r.x - b.r.x);
      if (!page || !tiles.length) return;
      t0 ||= now;
      // paused: the clock waits at the widget it is on
      if (handsOff.current && named) t0 = now - 1500 - 1900 * tiles.findIndex(t => t.el.dataset.tile === named);
      const n = Math.floor((now - t0 - 1500) / 1900);
      if (!handsOff.current && n >= 0) named = tiles[Math.min(n, tiles.length - 1)].el.dataset.tile as Kind;
      setNaming(named);
      const el = tiles.find(t => t.el.dataset.tile === named)?.el;
      const top = page.getBoundingClientRect();
      if (!el) {
        if (!handsOff.current) page.scrollTop += (grid.getBoundingClientRect().top - top.top - 40) * (reduced ? 1 : 0.09);
        return;
      }
      if (!handsOff.current) {
        const a = el.getBoundingClientRect();
        // the browser drops part pixels, so the last few are taken whole
        const d = a.top - top.top - Math.max(20, (top.height - a.height) * 0.38);
        page.scrollTop += reduced ? d : Math.abs(d) < 8 ? Math.sign(d) * Math.min(1, Math.abs(d)) : d * 0.07;
      }
      const r = box(el);
      const c = card.current!;
      const W = overlay.current!.clientWidth;
      const covers = (x: number) => Math.max(0, Math.min(r.x + r.w, x + c.offsetWidth) - Math.max(r.x, x));
      left = page.scrollTop >= page.scrollHeight - page.clientHeight - 3 && r.y + r.h > overlay.current!.clientHeight - c.offsetHeight - 24
        && covers(W - c.offsetWidth - 28) > covers(28) + 40;
      const goal = [r.x - 5, r.y - 5, r.w + 10, r.h + 10];
      ringAt = ringAt && !reduced ? ringAt.map((v, k) => v + (goal[k] - v) * 0.16) : goal;
      setRing({ x: ringAt[0], y: ringAt[1], w: ringAt[2], h: ringAt[3] });
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const c = card.current;
      const ho = hole.current;
      const bl = block.current;
      if (!overlay.current || !c || !ho || !bl) return;
      if (stage.current) {
        narrow.current = stage.current.narrow;
        setEditing(stage.current.editing);
      }
      const el = find(step.el);
      if (!el) {
        // "Draw my map" and Close both take the search away
        if (key === 'pick' && seen) return loved() >= 3 ? doing.current.go(1) : doing.current.onStop();
        gone ||= now;
        if (now - gone > (document.querySelector('main [aria-busy=true]') ? LOADING_MS : MISSING_MS)) doing.current.onStop();
        return;
      }
      gone = 0;
      seen ||= now;
      const W = overlay.current.clientWidth;
      const H = overlay.current.clientHeight;
      // for a moment, as what is above it may still be loading
      if (now - seen < 900 && !whole && key !== 'pick') {
        const page = scroller(el.parentElement);
        if (page) {
          const a = el.getBoundingClientRect();
          const b = page.getBoundingClientRect();
          page.scrollTop += a.top - b.top - Math.max(24, (b.height - a.height) / 2);
        }
      }
      const one = box(el);
      const end = step.to ? find(step.to) : null;
      const two = end ? box(end) : one;
      const main = whole ? document.querySelector('main') : null;
      const p = key === 'map' || whole ? 0 : 8;
      const r = main ? { ...box(main), x: 0, w: W } : one;
      const x0 = Math.max(0, r.x - p);
      const y0 = Math.max(main ? 0 : 4, r.y - p);
      const x1 = Math.min(W, (main ? W : two.x + two.w) + p);
      const y1 = Math.min(H, (main ? H : two.y + two.h) + p);

      const goal = [x0, y0, x1 - x0, y1 - y0];
      at = at && !reduced ? at.map((v, k) => (Math.abs(goal[k] - v) < 0.5 ? goal[k] : v + (goal[k] - v) * 0.2)) : goal;
      const [x, y, w, h] = at;
      Object.assign(ho.style, { transform: `translate(${x}px,${y}px)`, width: `${w}px`, height: `${h}px` });

      if (key === 'home') pan(now, el);

      const cw = c.offsetWidth;
      const ch = c.offsetHeight;
      const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
      let cx: number;
      let cy: number;
      if (key === 'pick' || whole) {
        cx = left ? 28 : W - cw - 28;
        cy = H - ch - 24;
      } else if (y + h + 16 + ch + 20 < H) {
        cx = clamp(x, 20, W - cw - 20);
        cy = y + h + 16;
      } else if (y - 16 - ch > 8) {
        cx = clamp(x, 20, W - cw - 20);
        cy = y - 16 - ch;
      } else if (x + w + 16 + cw + 20 < W || x - 16 - cw > 20) {
        cx = x + w + 16 + cw + 20 < W ? x + w + 16 : x - 16 - cw;
        cy = clamp(y, 12, H - ch - 20);
      } else {
        cx = x + 24;
        cy = y + h - ch - 24;
      }
      c.style.transform = `translate(${Math.round(cx)}px,${Math.round(cy)}px)`;
      c.style.opacity = '1';

      const [a, b2, c2, d] = [x0, y0, x1, y1].map(Math.round);
      bl.style.clipPath = mayTouch
        ? `polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,${a}px ${b2}px,${c2}px ${b2}px,${c2}px ${d}px,${a}px ${d}px,${a}px ${b2}px)`
        : '';
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [step, key, mayTouch, reduced, box, setRing]);

  // ------------------------------------------------------------ the demonstration
  useEffect(() => {
    if (key !== 'move') return;
    let live = true;
    const hand = cursor.current!;
    void (async () => {
      // Home may only just be opening
      for (let n = 0; live && n < 60 && !(stage.current?.layout && find('edit-home')); n++) await new Promise(r => setTimeout(r, 100));
      const page = scroller(find('widgets'));
      if (!live || !page) return;
      const done = await moveDemo({ live: () => live, page, box, ring: setRing, cursor: hand, overlay: overlay.current!, reduced });
      if (done && live) setTheirs(true);
    })();
    return () => {
      live = false;
      hand.style.opacity = '0';
      stage.current?.show(null);
      stage.current?.edit(false);
    };
  }, [key, box, setRing, reduced]);

  // ------------------------------------------------------------ the keyboard
  const free = key === 'move' && theirs;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const eat = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      const from = e.target as HTMLElement;
      if (e.key === 'Escape') {
        eat();
        return doing.current.onStop();
      }
      if (e.key === '/' && from.tagName !== 'INPUT') return eat();
      // their own widget: the arrows move it, and Tab goes from one to the next
      if (free && (e.key === 'Tab' || from.closest?.('[data-tile]'))) return;
      if (key !== 'pick' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        eat();
        return doing.current.go(e.key === 'ArrowRight' ? 1 : -1);
      }
      if (e.key !== 'Tab') return;
      const all = [
        ...(key === 'pick' ? find('love')?.querySelectorAll<HTMLElement>('button:not(:disabled),input') ?? [] : []),
        ...card.current!.querySelectorAll<HTMLElement>('button')
      ].filter(x => x.getClientRects().length && x.tabIndex >= 0);
      eat();
      all[(all.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [key, free]);

  const picking = key === 'pick';
  const need = Math.max(0, 3 - picked);
  const body = !free
    ? key === 'home' && stage.current?.narrow ? `${step.body} In a wider window you can move them around.` : step.body
    : editing
      ? 'Your turn. Drag one, or pull a corner to resize it. Press Done when you like it.'
      : 'That’s it. Hold a widget or press Edit home whenever you want to change it.';
  const last = i === steps.length - 1;

  return createPortal(
    <div ref={overlay} data-touring style={{ top: BAR }} className="pointer-events-none fixed inset-x-0 bottom-0 z-140 overflow-hidden">
      {!picking && (
        <div
          ref={block}
          aria-hidden
          onWheel={e => {
            const page = key === 'home' && scroller(find('widgets'));
            if (!page) return;
            setScrolled(true);
            page.scrollTop += e.deltaY;
          }}
          className="pointer-events-auto absolute inset-0"
        />
      )}
      {picking && <div ref={block} />}
      <div
        ref={hole}
        aria-hidden
        className={`absolute left-0 top-0 transition-shadow duration-350 ${picking || key === 'home' || key === 'move' ? '' : 'rounded-panel outline-2 outline-ink'}`}
        style={{ boxShadow: picking ? 'none' : `0 0 0 4000px rgba(9,7,8,${step.dim ?? 0.74})` }}
      />
      <div ref={ring} aria-hidden className="absolute left-0 top-0 rounded-panel opacity-0 outline-3 outline-coral transition-opacity duration-250" />
      <div ref={cursor} aria-hidden className="group absolute left-0 top-0 opacity-0 transition-opacity duration-250">
        <i className="absolute -left-6.5 -top-6.5 h-13 w-13 scale-30 rounded-full border-3 border-coral opacity-0 group-data-[down=1]:scale-100 group-data-[down=1]:opacity-100 group-data-[down=1]:transition-[scale] group-data-[down=1]:duration-450" />
        <svg viewBox="0 0 24 24" className="absolute -left-[3px] -top-0.5 h-8.5 w-8.5 origin-[4px_2px] fill-ink stroke-[#1c1716] stroke-[1.4] transition-transform duration-150 group-data-[down=1]:scale-84">
          <path d="M4 2l15 11.5-6.6.9 3.9 7.3-3 1.5-3.8-7.4L4 20.5z" />
        </svg>
      </div>
      <div
        ref={card}
        role="dialog"
        aria-label="Guided tour"
        aria-describedby="tour-body"
        className={`pointer-events-auto absolute left-0 top-0 rounded-panel bg-ink text-[#1c1716] opacity-0 shadow-lifted motion-safe:transition-[transform,opacity] motion-safe:duration-450 motion-safe:ease-[cubic-bezier(.22,.9,.24,1)] ${picking ? 'w-80 px-4.5 pb-3 pt-4' : 'w-89 px-5.5 pb-4.5 pt-5'}`}
      >
        <div aria-hidden className="flex gap-[5px]">
          {steps.map((s, n) => <i key={s.key} className={`h-1 flex-1 rounded-sm transition-colors duration-300 ${n <= i ? 'bg-[#e5484d]' : 'bg-[#1c1716]/16'}`} />)}
        </div>
        <div aria-live="polite">
        <h2 className={picking ? 'sr-only' : 'mb-1.5 mt-3.5 text-[22px] font-bold leading-[1.15] tracking-[-0.02em]'}>{step.title}</h2>
        <p id="tour-body" className={picking ? 'sr-only' : 'text-[15px] font-medium leading-[1.45] text-[#1c1716]/80'}>{body}</p>
        </div>
        {key === 'home' && (
          <div className="relative mt-3 h-16.5 border-t border-[#1c1716]/14 pt-[11px] text-[15px] font-medium leading-[1.45] text-[#1c1716]/80">
            {naming && <><b className="block pr-16 text-[#1c1716]">{NAMES[naming]}</b><span className="line-clamp-2">{DESC[naming]}</span></>}
            {naming && (
              <button type="button" onClick={() => setScrolled(s => !s)} className="absolute right-0 top-2 min-h-6 cursor-pointer text-[14px] font-bold text-[#1c1716]/70 hover:text-[#1c1716] focus-visible:outline-[#1c1716]!">
                {scrolled ? 'Go on' : 'Pause'}
              </button>
            )}
          </div>
        )}
        <div className={`flex min-h-8.5 items-center gap-2 ${picking ? 'mt-2' : 'mt-4.5'}`}>
          <button type="button" onClick={onStop} className="mr-auto cursor-pointer text-[14px] font-bold text-[#1c1716]/70 hover:text-[#1c1716] focus-visible:outline-[#1c1716]!">Skip tour</button>
          {stepTo(steps, i, -1, narrow.current) !== i && (
            <button type="button" onClick={() => go(-1)} className={`${B} border-[#1c1716]/30 hover:border-[#1c1716]`}>Back</button>
          )}
          {picking && need > 0 ? (
            <b role="status" className="text-[15px]">{need === 3 ? 'Pick three' : `${need} to go`}</b>
          ) : (
            <button type="button" data-next onClick={() => go(1)} className={`${B} border-coral bg-coral hover:border-coral-hover hover:bg-coral-hover`}>{last ? 'Finish' : 'Next'}</button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
