import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { closeAdd } from '@/app/layout/openAdd';
import { Check } from '@/components/icons';
import { StarFill, starFill } from '@/components/stars';
import { openLeave, useFriends } from '@/features/left/data';
import { useSay } from '@/features/left/parts';
import { TYPE_LABEL } from '@/features/home/widgets/shell';
import { supabase } from '@/lib/supabaseClient';
import {
  STATUS, STATUS_META, STATUS_ORDER, cachedLibrary, errText, fetchLibrary, libraryOwner, onLibraryChange, releaseState,
  removeFromLibrary, restoreShelf, saveCatalogItem, setShelfState, statusLabel, takeOffShelf
} from './api';
import type { LibraryItem, ShelfPatch, Status } from './api';
import { FinishPopup } from './FinishDialog';
import { MENU_SAVED, ROOM, isTextField, place } from './menuTag';
import type { MenuSaved, Tagged } from './menuTag';
import { onlyWanted } from './shelf';
import { partSaved } from './useLooseEnds';

type Open = {
  n: number;
  t: Tagged;
  /** The title's cover, or whatever stands for it: outlined while the menu is open. */
  cover: Element;
  /** Where the pointer was, or null when a key opened it. */
  at: { x: number; y: number } | null;
  state: object | undefined;
};
/** What only the database knows: whether it is out, and whether you reviewed it. */
type Facts = { release: string | null; reviewed: boolean };
/** A title with everything a change to it needs, and how it stood before. */
type Ready = { uid: string; id: number; t: Tagged; release: string | null; was: LibraryItem | null };

const ROW =
  'flex h-8 w-full shrink-0 cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-[6px] px-2.5 text-left text-[14px] font-semibold outline-none! hover:bg-ink/10 focus-visible:bg-ink/10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink/60 disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent';
const LINE = <i aria-hidden className="mx-1 my-1.5 h-px shrink-0 bg-ink/12" />;
const SAID: Record<Exclude<Status, 'finished'>, (t: Tagged) => string> = {
  not_started: t => `Added to ${statusLabel(STATUS.notStarted, t.type).toLowerCase()}`,
  in_progress: t => `${statusLabel(STATUS.inProgress, t.type)} now`,
  shelved: () => 'Shelved',
  gave_up: () => 'Gave up on it'
};

const same = (t: Tagged) => (i: LibraryItem) => (t.id ? i.mediaId === t.id : i.type === t.type && i.externalId === t.ext);
const read = (el: Element) => JSON.parse(el.getAttribute('data-title')!) as Tagged;

/** The cover in this mark; for a bare name, the same title's cover elsewhere on the page. */
function coverOf(mark: Element) {
  const t = read(mark);
  const twin = () =>
    [...document.querySelectorAll('[data-title]')].find(m => {
      const o = read(m);
      return o.type === t.type && (t.id ? o.id === t.id : o.ext === t.ext) && m.querySelector('[data-cv]');
    });
  return mark.querySelector('[data-cv]') ?? twin()?.querySelector('[data-cv]') ?? mark;
}

/** Right-click on any title. One of these for the whole app, over everything else. */
export default function TitleMenu() {
  const navigate = useNavigate();
  const { pathname, search, state: here } = useLocation();
  const [open, setOpen] = useState<Open | null>(null);
  const [facts, setFacts] = useState<Facts | null>(null);
  const [asking, setAsking] = useState<(Ready & { stars?: number; /** Said once the question is gone, or it would cover its buttons. */ after?: () => void }) | null>(null);
  const [, redraw] = useState(0);
  const { say, toast } = useSay();
  const friends = useFriends(true);
  const layer = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  /** What had focus before the first menu: it gets it back. */
  const before = useRef<HTMLElement | null>(null);
  const busy = useRef(false);

  const close = useCallback(() => {
    setOpen(null);
    const el = before.current;
    before.current = null;
    if (el?.isConnected) el.focus({ preventScroll: true });
  }, []);

  useEffect(() => onLibraryChange(() => redraw(n => n + 1)), []);
  useEffect(() => close(), [pathname, search, close]);

  useEffect(() => {
    let n = 0;
    const on = (e: MouseEvent) => {
      const key = e.button !== 2;
      let el = e.target as Element | null;
      if (layer.current?.contains(el)) {
        if (key || menu.current?.contains(el)) return;
        el = document.elementsFromPoint(e.clientX, e.clientY).find(x => !layer.current!.contains(x)) ?? null;
      }
      const mark =
        isTextField(el) || el?.closest('[data-no-menu]') || document.querySelector('[data-touring]') ? null : el?.closest('[data-title]');
      if (!mark) return close();
      e.preventDefault();
      before.current ??= document.activeElement as HTMLElement | null;
      setFacts(null);
      setOpen({
        n: ++n, t: read(mark), cover: coverOf(mark), at: key ? null : { x: e.clientX, y: e.clientY },
        state: JSON.parse(mark.closest('[data-opens-with]')?.getAttribute('data-opens-with') ?? 'null') ?? undefined
      });
    };
    window.addEventListener('contextmenu', on);
    return () => window.removeEventListener('contextmenu', on);
  }, [close]);

  // ------------------------------------------------------------ what is known of it

  const id = open?.t.id ?? (open && cachedLibrary().find(same(open.t))?.mediaId) ?? null;
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void (async () => {
      const uid = (await supabase.auth.getSession()).data.session?.user.id;
      if (!uid) return;
      void fetchLibrary(uid).then(() => alive && redraw(n => n + 1), () => {});
      if (!id) return;
      const [media, review] = await Promise.all([
        supabase.from('media').select('release_date').eq('id', id).maybeSingle(),
        supabase.from('reviews').select('id').eq('user_id', uid).eq('media_id', id).maybeSingle()
      ]);
      if (alive && !media.error && !review.error) setFacts({ release: media.data?.release_date ?? null, reviewed: !!review.data });
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, [open, id]);

  // ------------------------------------------------------------ where it stands

  useLayoutEffect(() => {
    const l = layer.current;
    const m = menu.current;
    if (!open || !l || !m) return;
    // the pointer is measured from the window, the menu from its layer
    const o = l.getBoundingClientRect();
    const c = open.cover.getBoundingClientRect();
    const p = open.at ?? { x: c.left + Math.min(40, c.width / 2), y: c.top + Math.min(40, c.height / 2) };
    const to = place(
      { x: p.x - o.left, y: p.y - o.top },
      { w: m.offsetWidth, h: m.offsetHeight }, { w: l.offsetWidth, h: l.offsetHeight }
    );
    Object.assign(m.style, { left: `${to.x}px`, top: `${to.y}px`, transformOrigin: to.from });
  });
  useLayoutEffect(() => menu.current?.focus({ preventScroll: true }), [open]);

  const isOpen = !!open;
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      // a shortcut may move everything under it
      if (e.ctrlKey || e.metaKey) return e.key === 'Control' || e.key === 'Meta' ? undefined : close();
      // nothing behind the menu hears a key, or Esc would also close the search under it
      e.stopPropagation();
      if (e.key === 'Escape' || e.key === 'Tab') {
        e.preventDefault();
        return close();
      }
      const list = [...(menu.current?.querySelectorAll<HTMLElement>('[data-item]:not(:disabled)') ?? [])];
      const at = list.indexOf(document.activeElement as HTMLElement);
      const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? list.length - 1 : at - 1, Home: 0, End: list.length - 1 }[e.key];
      if (to !== undefined) {
        e.preventDefault();
        list[(to + list.length) % list.length]?.focus();
      }
      const on = document.activeElement as HTMLElement;
      if (on.role !== 'slider') return;
      const step = { ArrowLeft: -0.5, ArrowRight: 0.5 }[e.key];
      if (step) on.dispatchEvent(new CustomEvent('ra-step', { detail: step }));
      if (step || e.key === 'Enter' || e.key === ' ') e.preventDefault();
      if (e.key === 'Enter' || e.key === ' ') on.dispatchEvent(new CustomEvent('ra-step', { detail: 0 }));
    };
    const away = () => close();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', away);
    window.addEventListener('blur', away);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', away);
      window.removeEventListener('blur', away);
    };
  }, [isOpen, close]);

  // ------------------------------------------------------------ what it does

  /** One thing at a time, with its trouble said in the message at the bottom. */
  const run = async (work: () => Promise<void>) => {
    if (busy.current) return say({ text: 'Still saving the last one. Try again in a moment.' });
    busy.current = true;
    try {
      await work();
    } catch (e) {
      console.error('[RateAnything] right-click menu', e);
      say({ text: errText(e, 'Could not save that. Try again.') });
    } finally {
      busy.current = false;
    }
  };

  /** Saves the title first when nobody has, and notes how it stood: that is what Undo returns to. */
  const ready = async (t: Tagged): Promise<Ready> => {
    const uid = (await supabase.auth.getSession()).data.session?.user.id;
    if (!uid) throw new Error('You’re signed out.');
    const shelf = libraryOwner() === uid && cachedLibrary().length ? cachedLibrary() : await fetchLibrary(uid);
    const was = shelf.find(same(t)) ?? null;
    let mediaId = t.id ?? was?.mediaId;
    if (!mediaId) {
      say({ text: 'One moment…' });
      mediaId = await saveCatalogItem(t.type, t.ext!);
      partSaved(t.type, t.ext!, mediaId);
      say(null);
    }
    let release = was?.releaseDate ?? facts?.release ?? null;
    if (!release) {
      const { data, error } = await supabase.from('media').select('release_date').eq('id', mediaId).maybeSingle();
      if (error) throw error;
      release = data?.release_date ?? null;
    }
    return { uid, id: mediaId, t: { ...t, id: mediaId }, release, was };
  };
  /** For anything but waiting for a title: not before it exists. */
  const out = (r: Ready) => {
    if ((!r.was || onlyWanted(r.was)) && !releaseState(r.release).released) throw new Error('This isn’t out yet.');
    return r;
  };

  const told = (r: Ready) =>
    window.dispatchEvent(new CustomEvent<MenuSaved>(MENU_SAVED, { detail: { id: r.id, ext: r.t.ext, type: r.t.type } }));
  const done = (r: Ready, text: string, undo: () => Promise<void>) => {
    told(r);
    say({
      text,
      undo: () => {
        say(null);
        void undo().then(() => told(r)).catch(e => say({ text: errText(e, 'Could not undo that.') }));
      }
    });
  };
  /** Saves, and hands back what says so. */
  const change = async (r: Ready, patch: ShelfPatch, text: string) => {
    await setShelfState(r.uid, r.id, patch);
    return () => done(r, text, () => (r.was ? restoreShelf(r.uid, r.was) : removeFromLibrary(r.uid, r.id)));
  };
  const ask = (a: NonNullable<typeof asking>) => {
    say(null);
    setAsking(a);
  };

  const rate = (t: Tagged, n: number) => run(async () => {
    const r = out(await ready(t));
    const status = r.was?.status;
    // the same star again takes the rating off, as everywhere else
    if (n === r.was?.rating) return (await change(r, { rating: null }, `Rating removed from ${t.title}`))();
    // stars on something not begun mean it was finished, so they are saved with the answer
    const tell = status && status !== STATUS.notStarted
      ? await change(r, { rating: n }, `${n} ${n === 1 ? 'star' : 'stars'} for ${t.title}`) : undefined;
    if (status === STATUS.finished) return tell?.();
    ask({ ...r, stars: n, after: tell });
  });

  const pick = (t: Tagged, s: Status) => run(async () => {
    const got = await ready(t);
    const r = s === STATUS.notStarted ? got : out(got);
    if (s === STATUS.finished) return ask(r);
    if (s !== r.was?.status) (await change(r, { status: s }, SAID[s](t)))();
  });

  const finish = (r: Ready & { stars?: number }, finished: ShelfPatch['finished'], stars?: number | null) => run(async () => {
    const rating = stars === undefined ? r.stars : stars;
    const tell = await change(r, { status: STATUS.finished, finished, ...(rating !== undefined && { rating }) },
      r.was?.status === STATUS.finished ? `Saved ${r.t.title}` : `${statusLabel(STATUS.finished, r.t.type)} ${r.t.title}`);
    tell();
  });

  const favourite = (t: Tagged) => run(async () => {
    const r = out(await ready(t));
    const on = !r.was?.favourited;
    await setShelfState(r.uid, r.id, r.was ? { favourited: on } : { favourited: on, status: STATUS.notStarted });
    done(r, `${t.title} ${on ? 'added to' : 'removed from'} favourites`,
      () => (r.was ? setShelfState(r.uid, r.id, { favourited: !on }) : removeFromLibrary(r.uid, r.id)));
  });

  const remove = (t: Tagged, reviewed: boolean) => run(async () => {
    const r = await ready(t);
    const undo = await takeOffShelf(r.uid, r.id);
    done(r, `Removed from your shelves${reviewed ? ', with your review' : ''}`, undo);
  });

  const go = (o: Open, write?: boolean) => run(async () => {
    const r = await ready(o.t);
    if (write) out(r);
    const to = `/${o.t.type}s/${r.id}`;
    const stay = to === pathname;
    // whatever covers the page would still be over the next one
    closeAdd();
    navigate(to, { replace: stay, state: { ...(stay ? (here as object | null) : o.state), ...(write && { write: Date.now() }) } });
  });

  // ------------------------------------------------------------ screen

  const own = open && cachedLibrary().find(same(open.t));
  const release = own?.releaseDate ?? facts?.release ?? null;
  // until the date is known it is taken to be out; saving checks again
  const soon = (!own || onlyWanted(own)) && !!release && !releaseState(release).released;
  const act = (work: () => unknown) => () => {
    close();
    void work();
  };

  return (
    <>
      {open && createPortal(
        <div
          ref={layer}
          className="fixed inset-0 z-160"
          // a click outside only closes the menu: this takes it, not what is underneath
          onPointerDown={e => e.stopPropagation()}
          onMouseDown={e => e.target === layer.current && e.preventDefault()}
          onClick={e => e.target === layer.current && close()}
          onWheel={e => !menu.current?.contains(e.target as Node) && close()}
        >
          <Outline key={open.n} el={open.cover} layer={layer} />
          <div
            key={`m${open.n}`}
            ref={menu}
            role="menu"
            aria-label={open.t.title}
            tabIndex={-1}
            style={{ maxHeight: ROOM }}
            className="absolute flex w-59 flex-col overflow-y-auto rounded-card border border-ink/14 bg-overlay p-1.5 text-ink shadow-[0_10px_28px_rgba(0,0,0,.45)] outline-none! scrollbar-thin motion-safe:animate-[menuIn_.13s_ease-out]"
          >
            <div className="px-2.5 pb-1.5 pt-1">
              <b className="line-clamp-2 text-[16px] leading-[1.2] [overflow-wrap:anywhere]">{open.t.title}</b>
              <span className="mt-0.5 block text-[13px] text-ink/62">
                {[TYPE_LABEL[open.t.type], open.t.year ?? release?.slice(0, 4)].filter(Boolean).join(', ')}{soon && '. Not out yet'}
              </span>
            </div>
            <Rate value={own?.rating ?? 0} off={soon} onPick={n => act(() => rate(open.t, n))()} />
            {LINE}
            {STATUS_ORDER.map(s => {
              const on = s === own?.status;
              return (
                <button key={s} type="button" role="menuitemradio" data-item aria-checked={on} tabIndex={-1} disabled={soon && s !== STATUS.notStarted}
                  onClick={act(() => (on && s !== STATUS.finished ? undefined : pick(open.t, s)))} className={ROW}>
                  <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: STATUS_META[s].dot }} />
                  {statusLabel(s, open.t.type)}
                  {on && <span className="ml-auto"><Check size={14} /></span>}
                </button>
              );
            })}
            {LINE}
            {`/${open.t.type}s/${id}` !== pathname && (
              <Item onClick={act(() => go(open))}>Open details</Item>
            )}
            <Item disabled={soon} onClick={act(() => favourite(open.t))}>{own?.favourited ? 'Remove from favourites' : 'Add to favourites'}</Item>
            {!!friends?.length && (
              <Item onClick={act(() => run(async () => {
                const r = await ready(open.t);
                openLeave({ media: { id: r.id, title: open.t.title, type: open.t.type, cover: open.t.cover } });
              }))}>Leave it for a friend</Item>
            )}
            <Item disabled={soon} onClick={act(() => go(open, true))}>{facts?.reviewed ? 'Edit your review' : 'Write a review'}</Item>
            {own && (
              <>
                {LINE}
                <Item onClick={act(() => remove(open.t, !!facts?.reviewed))}>Remove from shelves</Item>
              </>
            )}
          </div>
        </div>,
        document.body
      )}
      {asking && (
        <FinishPopup
          item={{ title: asking.t.title, type: asking.t.type, releaseDate: asking.release, cover: asking.t.cover }}
          saved={asking.was?.status === STATUS.finished ? { at: asking.was.finishedAt, precision: asking.was.finishedPrecision } : null}
          rating={asking.stars === undefined ? asking.was?.rating ?? 0 : undefined}
          onClose={() => {
            setAsking(null);
            asking.after?.();
          }}
          onPick={(f, stars) => {
            setAsking(null);
            void finish(asking, f, stars);
          }}
        />
      )}
      {toast}
    </>
  );
}

const Item = ({ children, ...rest }: { children: string; disabled?: boolean; onClick: () => void }) => (
  <button type="button" role="menuitem" data-item tabIndex={-1} className={ROW} {...rest}>{children}</button>
);

/** Five stars as one slider, in halves: the pointer or the left and right keys choose, a press saves. */
function Rate({ value, off, onPick }: { value: number; off: boolean; onPick: (n: number) => void }) {
  const [over, setOver] = useState(0);
  const el = useRef<HTMLDivElement>(null);
  const shown = over || value;
  // the menu hears the keys first and passes the slider its own
  const latest = useRef({ shown, onPick });
  latest.current = { shown, onPick };
  useEffect(() => {
    const at = el.current;
    const on = (e: Event) => {
      const by = (e as CustomEvent<number>).detail;
      const now = latest.current;
      if (by) setOver(Math.max(0.5, Math.min(5, now.shown + by)));
      else if (now.shown) now.onPick(now.shown);
    };
    at?.addEventListener('ra-step', on);
    return () => at?.removeEventListener('ra-step', on);
  }, []);
  const under = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0.5, Math.min(5, Math.ceil(((e.clientX - r.left) / r.width) * 10) / 2));
  };
  return (
    <div
      ref={el}
      role="slider"
      data-item={off ? undefined : ''}
      tabIndex={-1}
      aria-label="Your rating"
      aria-valuemin={0}
      aria-valuemax={5}
      aria-valuenow={shown}
      aria-valuetext={shown ? `${shown} of 5 stars` : 'Not rated'}
      aria-disabled={off || undefined}
      onPointerMove={e => !off && setOver(under(e))}
      onPointerLeave={() => setOver(0)}
      onClick={e => !off && onPick(under(e))}
      className={`mx-1 flex h-9 w-fit shrink-0 items-center rounded-[6px] px-0.5 outline-none! focus-visible:bg-ink/10 ${off ? 'opacity-40' : 'cursor-pointer'}`}
    >
      {[1, 2, 3, 4, 5].map(i => (
        <span key={i} className="flex w-8 justify-center"><StarFill fraction={starFill(shown, i)} size={26} solid /></span>
      ))}
    </div>
  );
}

/** Drawn over the cover instead of on it: most covers sit in a box that would cut it off. It
 *  follows the cover, which can still be settling or drifting (the map), and stops at the edge
 *  of whatever the cover scrolls in. */
function Outline({ el, layer }: { el: Element; layer: React.RefObject<HTMLDivElement | null> }) {
  const box = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    let scroller = el.parentElement;
    while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflow)) scroller = scroller.parentElement;
    ring.current!.style.borderRadius = getComputedStyle(el).borderRadius;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const l = layer.current;
      if (!l || !box.current || !ring.current) return;
      const o = l.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const c = scroller?.getBoundingClientRect() ?? o;
      const px = (v: number) => `${v}px`;
      ring.current.hidden = !el.isConnected || !r.width;
      Object.assign(ring.current.style, { left: px(r.left - o.left), top: px(r.top - o.top), width: px(r.width), height: px(r.height) });
      box.current.style.clipPath = `inset(${px(c.top - o.top)} ${px(o.right - c.right)} ${px(o.bottom - c.bottom)} ${px(c.left - o.left)})`;
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [el, layer]);
  return (
    <div ref={box} aria-hidden className="pointer-events-none absolute inset-0">
      <div ref={ring} data-ring className="absolute outline-3 outline-offset-2 outline-coral" />
    </div>
  );
}
