/**
 * The customisable home: a grid of widgets the user arranges themselves.
 *
 * react-grid-layout does the dragging, resizing and push-down. What is here is
 * everything around it — loading and saving the arrangement, edit mode and its
 * chrome, the add sheet, and dragging a new widget in from it.
 *
 * Free placement is the one setting that matters: `noCompactor` means a gap the user
 * leaves stays a gap, and dropping on another tile pushes it down rather than
 * swapping or refusing.
 */
import { Fuse } from '@/components/Fuse';
import { CORAL, GHOST, TOAST, UNDO } from '@/components/controls';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import GridLayout, { calcGridItemPosition, useContainerWidth, verticalCompactor } from 'react-grid-layout';
import type { Layout, LayoutItem, ResizeHandleAxis } from 'react-grid-layout';
import { useReducedMotion } from '@/components/motion';
import { Close } from '@/components/icons';
import { Skeleton } from '@/components/Skeleton';
import { STATUS, cachedLibrary, errText, libraryOwner, removeFromLibrary, setShelfState } from '@/features/library/api';
import type { LibraryItem } from '@/features/library/api';
import { onlyWanted } from '@/features/library/shelf';
import type { Status } from '@/features/library/shelf';
import { cachedFriends, cachedLayout, cachedThemes, fetchFriendFeed, fetchThemes, forgetCommunity, loadLayout, saveLayout, skipRating } from './data';
import type { FriendEvent } from './data';
import {
  AGE_DEFAULT,
  COLS,
  DEF_SIZE,
  ghostSize,
  GAP,
  EMPTY_ROWS,
  LIM,
  NAMES,
  ROW_H,
  NARROW,
  NARROW_COLS,
  bottom,
  defaultLayout,
  firstFree,
  hash,
  narrowed,
  resolve,
  sizeName
} from './layout';
import type { Age, Kind, Media, Patch, Widget } from './layout';
import { today } from './widgets';
import { Body, IGNORE } from './body';
import { BIN_H, scroller, useDragIn } from './dragIn';
import { Presets } from './presets';
import { stage } from '@/features/tour/steps';
import type { Demo } from '@/features/tour/steps';
import { AddButton, AddSheet } from './sheet';
import type { Logged } from './stats';

const HANDLES: ResizeHandleAxis[] = ['nw', 'ne', 'sw', 'se'];
const SAVE_AFTER = 600;
const HOLD_MS = 450;
const HOLD_SLOP = 8;
const BIN_OPEN = 84;

/** Only the part of a widget the grid owns. Media filters are saved the same way but
 *  never move a tile, so they are compared separately. */
const shape = (l: readonly Widget[]) =>
  JSON.stringify(
    l.map(w => [w.kind, w.x, w.y, w.w, w.h, w.media, w.age ?? '', w.seed ?? null, w.dials ?? null, w.addon ?? ''])
  );

/**
 * Where each underlay cell goes.
 *
 * Measured with react-grid-layout's own function rather than laid out as a CSS grid
 * with twelve `1fr` columns. They look equivalent and are not: RGL rounds every edge
 * to a whole pixel and then nudges each item's width so the gap to its neighbour comes
 * out exactly right, while `1fr` splits the remainder in fractional layout units. The
 * two drift by a pixel or so per column, which is plainly visible when a dashed cell
 * is supposed to sit directly behind a dashed tile.
 */
function cells(width: number, rows: number) {
  const params = {
    margin: [GAP, GAP] as const,
    containerPadding: [0, 0] as const,
    containerWidth: width,
    cols: COLS,
    rowHeight: ROW_H,
    maxRows: Infinity
  };
  const out: { x: number; y: number; left: number; top: number; width: number; height: number }[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < COLS; x++) {
      out.push({ x, y, ...calcGridItemPosition(params, x, y, 1, 1) });
    }
  }
  return out;
}

/**
 * The dashed grid behind the grid.
 *
 * Its own memoised component so a drag cannot touch it. Placing a widget re-renders
 * this page every time the pointer crosses into a new cell, and rebuilding a couple
 * of hundred absolutely positioned cells each time is a good part of why adding a
 * widget stuttered where moving one — which never leaves react-grid-layout — does not.
 */
const Underlay = memo(function Underlay({ width, rows }: { width: number; rows: number }) {
  const grid = useMemo(() => cells(width, rows), [width, rows]);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {grid.map(c => (
        <span
          key={`${c.x},${c.y}`}
          data-cell
          className="absolute rounded-panel bg-ink/3"
          style={{ left: c.left, top: c.top, width: c.width, height: c.height }}
        />
      ))}
    </div>
  );
});


/** Is this pointer event down in the rail's band? */
const lowOnScreen = (e: Event) => {
  const y = (e as MouseEvent).clientY;
  return typeof y === 'number' && y > window.innerHeight - BIN_H;
};

const canResize = (kind: Kind) => LIM[kind][0] !== LIM[kind][1] || LIM[kind][2] !== LIM[kind][3];


type Props = {
  items: LibraryItem[];
  userId: string;
  editing: boolean;
  onEditing: (editing: boolean) => void;
};

export default function WidgetGrid({ items, userId, editing, onEditing }: Props) {
  const reduced = useReducedMotion();
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });

  // Seeded from the last visit's answers, so pressing back lands on the home that was
  // there rather than on a blank waiting for the database. The fetches below still run
  // and quietly replace whatever has changed.
  const [layout, setLayout] = useState<Widget[] | null>(() => cachedLayout(userId));
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [themes, setThemes] = useState<ReadonlyMap<number, readonly string[]>>(
    () => cachedThemes(items.map(i => i.mediaId)) ?? new Map()
  );
  const [friends, setFriends] = useState<FriendEvent[]>(() => cachedFriends(userId) ?? []);
  const [friendsError, setFriendsError] = useState('');
  const standIn = useRef(false);

  const [sheet, setSheet] = useState(false);
  const [peek, setPeek] = useState(false);
  const [picks, setPicks] = useState<Partial<Record<Kind, [number, number]>>>({});
  const [live, setLive] = useState(''); // what a screen reader hears after a keyboard move
  const [flash, setFlash] = useState<Kind | null>(null);
  const [sizing, setSizing] = useState<{ kind: Kind; w: number; h: number } | null>(null);
  /**
   * Which handle a live resize is pulling on.
   *
   * RGL bounds the element react-resizable actually draws with `maxW` alone, which
   * cannot say which edge is moving — so one number has to serve both, and whichever
   * it is fits only half the gesture. The grid's own `gridBounds` constraint knows
   * better and clamps the *layout* per handle, which is why a resize snapped back
   * instead of stopping: east stops at the last column, west at the first. This is
   * that same rule, applied to the pixels.
   */
  const [grip, setGrip] = useState<ResizeHandleAxis | null>(null);
  const westward = grip ? grip.endsWith('w') : false;
  /**
   * The bound to use when we do not know which edge is moving.
   *
   * The looser of the two, deliberately. Guessing the wrong edge does not look wrong,
   * it stops the resize dead: pick the east rule for a tile against the right wall and
   * `maxW` equals the width it already has, so the west handle has nowhere to go and
   * the gesture does nothing at all. Too loose only lets the dragged element outrun
   * the grid's edge by a few pixels while the mouse is down.
   */
  const room = (w: Widget) => Math.max(w.x + w.w, COLS - w.x);

  // One clock for the whole page. Twelve widgets each calling new Date() would be
  // twelve chances to disagree about what "today" is across a midnight.
  const [now, setNow] = useState(() => new Date());
  // left open overnight, "today" has to move on
  useEffect(() => {
    const look = () => setNow(was => (new Date().toDateString() === was.toDateString() ? was : new Date()));
    const t = setInterval(look, 60_000);
    return () => clearInterval(t);
  }, []);

  // ------------------------------------------------------------------ loading

  useEffect(() => {
    // An empty id is not a user, it is the moment before auth answers. Postgres
    // rejects '' as a uuid, so asking anyway bought two red banners and a flash of the
    // default layout on every reload.
    if (!userId) return;
    let alive = true;
    loadLayout(userId)
      .then(l => alive && setLayout(l))
      .catch(e => {
        if (!alive) return;
        // The arrangement is a preference, not the content. Falling back to the
        // default beats showing an empty page because one column would not read.
        setLoadError(errText(e, 'Could not load your home layout; showing the default. Changes to it won’t be kept.'));
        standIn.current = true;
        setLayout(defaultLayout());
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    const refresh = () => {
      fetchFriendFeed(userId)
        .then(f => {
          if (!alive) return;
          setFriends(f);
          setFriendsError('');
        })
        .catch(e => alive && setFriendsError(errText(e, 'Could not load your friends’ activity.')));
    };
    refresh();
    window.addEventListener('ra-friends-changed', refresh);
    window.addEventListener('ra-friends-activity', refresh);
    return () => {
      alive = false;
      window.removeEventListener('ra-friends-changed', refresh);
      window.removeEventListener('ra-friends-activity', refresh);
    };
  }, [userId]);

  const ids = useMemo(() => items.map(i => i.mediaId), [items]);
  useEffect(() => {
    let alive = true;
    // Not fatal: without themes the taste tile says so and everything else is fine.
    fetchThemes(ids)
      .then(t => alive && setThemes(t))
      .catch(e => console.error('[RateAnything] theme lookup failed', e));
    return () => {
      alive = false;
    };
  }, [ids]);

  // ------------------------------------------------------------------- saving

  const saved = useRef<string>('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The tail of the save queue. Every write waits for the one before it. */
  const writes = useRef<Promise<void>>(Promise.resolve());

  const flush = useCallback(
    (next: Widget[]) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      // being sent now, so unmount must not send it again
      pending.current = null;
      const attempt = shape(next);
      // the default is only standing in for a layout that would not load: saving it would replace the real one
      if (attempt === saved.current || standIn.current) return;
      // what the server will have once this is through, so that going back meanwhile is a change too
      saved.current = attempt;
      // Chained, not fired off: two saves in flight can arrive out of order, and the
      // loser is whatever the server keeps. `saved` would then name an arrangement
      // that was never stored, so the grid refuses to send it again and the newest
      // layout is lost until something else changes.
      writes.current = writes.current
        .then(() => saveLayout(userId, next))
        .then(() => setSaveError(''))
        .catch(e => {
          if (saved.current === attempt) saved.current = 'not saved';
          setSaveError(errText(e, 'Could not save your home layout.'));
        });
    },
    [userId]
  );

  /** The arrangement a debounce is still holding, if any. */
  const pending = useRef<Widget[] | null>(null);

  /**
   * The preset just applied, and the home it replaced.
   *
   * A preset throws away an arrangement the user may have spent a while on, and the
   * only way back without it is to rebuild by hand, so the old one is kept until the
   * toast goes.
   */
  const [applied, setApplied] = useState<{ name: string; was: Widget[] } | null>(null);

  /** Optimistic: the grid moves now and the write catches up. */
  const commit = useCallback(
    (next: Widget[]) => {
      setLayout(next);
      pending.current = next;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        pending.current = null;
        flush(next);
      }, SAVE_AFTER);
    },
    [flush]
  );

  // Remember what the server already has, so the first onLayoutChange — which RGL
  // fires on mount — does not write the layout straight back unchanged.
  useEffect(() => {
    if (layout && !saved.current) saved.current = shape(layout);
  }, [layout]);

  // Leaving edit mode saves at once rather than waiting out the debounce: Done is a
  // promise that it is kept, and a close or a crash in those 600ms would break it.
  const wasEditing = useRef(editing);
  useEffect(() => {
    if (wasEditing.current && !editing) {
      if (layout) flush(layout);
      setPeek(false);
      setSheet(false);
    }
    wasEditing.current = editing;
  }, [editing, layout, flush]);

  // Leaving the page inside the debounce window sends the pending change rather
  // than cancelling it with the timer.
  const latestFlush = useRef(flush);
  useEffect(() => {
    latestFlush.current = flush;
  }, [flush]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (pending.current) latestFlush.current(pending.current);
    },
    []
  );

  // Unmount covers going somewhere else in the app. It does not run when the tab is
  // closed or reloaded, so a change made in the last 600ms went with it. This is the
  // event that does fire on both, and on a phone being put down.
  useEffect(() => {
    const hidden = () => {
      if (document.hidden && pending.current) latestFlush.current(pending.current);
    };
    document.addEventListener('visibilitychange', hidden);
    return () => document.removeEventListener('visibilitychange', hidden);
  }, []);

  useEffect(() => {
    if (!applied) return;
    const t = setTimeout(() => setApplied(null), 4500);
    return () => clearTimeout(t);
  }, [applied]);

  // ------------------------------------------------------------------ actions

  // `stars` left out means leave the rating alone; null clears it. Both go in the
  // one write, so a finish can never land without the rating the user gave it.
  const finish = useCallback(async (item: Logged, stars?: number | null) => {
    forgetCommunity();
    await setShelfState(libraryOwner(), item.mediaId, {
      status: STATUS.finished,
      finished: today(new Date()),
      ...(stars === undefined ? {} : { rating: stars })
    });
  }, []);

  const setStatus = useCallback(
    async (item: Logged, status: Status, stars?: number | null, ratedAt?: string | null) => {
      forgetCommunity();
      await setShelfState(libraryOwner(), item.mediaId, {
        status,
        ...(stars === undefined ? {} : { rating: stars, ...(ratedAt === undefined ? {} : { ratedAt }) })
      });
    },
    []
  );

  const shelve = useCallback(async (mediaId: number, on: boolean) => {
    // not_started is the only status this adds, and the only one it will take away:
    // a title the user has since started or rated is not a widget button's to drop.
    // A suggestion can be a minute stale, so the shelf is asked rather than trusted.
    const held = cachedLibrary().find(i => i.mediaId === mediaId);
    if (held && !onlyWanted(held)) return;
    forgetCommunity();
    if (on) await setShelfState(libraryOwner(), mediaId, { status: STATUS.notStarted });
    else await removeFromLibrary(libraryOwner(), mediaId);
  }, []);

  const rate = useCallback(async (mediaId: number, stars: number) => {
    forgetCommunity();
    await setShelfState(libraryOwner(), mediaId, { rating: stars });
  }, []);

  const skip = useCallback(async (mediaId: number, on: boolean) => {
    await skipRating(libraryOwner(), mediaId, on ? new Date().toISOString() : null);
  }, []);

  const ctx = useMemo(
    () => ({
      userId,
      items: items as Logged[],
      themes, friends, friendsError, now,
      finish, setStatus, shelve, rate, skip
    }),
    [userId, items, themes, friends, friendsError, now, finish, setStatus, shelve, rate, skip]
  );

  // Read through a ref so these two can be the same functions for the life of the
  // grid: a tile that is handed a new callback on every render re-renders with it.
  const asItStands = useRef(layout);
  useEffect(() => {
    asItStands.current = layout;
  }, [layout]);

  const setMedia = useCallback(
    (kind: Kind, media: Media) => {
      const l = asItStands.current;
      if (l) commit(l.map(w => (w.kind === kind ? { ...w, media } : w)));
    },
    [commit]
  );

  const setAge = useCallback(
    (kind: Kind, age: Age) => {
      const l = asItStands.current;
      if (l) commit(l.map(w => (w.kind === kind ? { ...w, age } : w)));
    },
    [commit]
  );

  const setPatch = useCallback(
    (kind: Kind, patch: Patch) => {
      const l = asItStands.current;
      if (l) commit(l.map(w => (w.kind === kind ? { ...w, ...patch } : w)));
    },
    [commit]
  );

  // No undo toast: the widget is still in the add sheet, one drag away, and the
  // layout is saved either way.
  const remove = (kind: Kind) => {
    if (layout) commit(layout.filter(w => w.kind !== kind));
  };

  const add = (kind: Kind) => {
    if (!layout) return;
    // DEF_SIZE, not the first button: sizeOptions is ordered by area, so sizes[0] is
    // the smallest the widget allows rather than the one it is meant to arrive at
    const [w, h] = picks[kind] ?? DEF_SIZE[kind];
    const spot = firstFree(layout, w, h);
    commit([...layout, { kind, ...spot, w, h, media: 'all' }]);
    setSheet(false);
    setFlash(kind);
  };

  // ------------------------------------------------- dragging a card onto the grid

  const [binned, setBinned] = useState(false);
  const { drag, slot, ghost, start: startDrag } = useDragIn({
    layout,
    width,
    containerRef,
    // the rail belongs to both drags, so the flag it sets lives out here
    onBinned: setBinned,
    onDrop: (kind, at, w, h) => {
      if (!layout) return;
      commit(resolve([...layout, { kind, ...at, w, h, media: 'all' }], kind));
      setSheet(false);
      // no flash: Enter-to-add needs to say where the widget went, a drop does not —
      // you are already looking at the spot, and the outline only reads as a tile
      // that has not finished landing
    }
  });
  /** Which existing tile is being dragged, so the rail can offer to remove it. */
  const [moving, setMoving] = useState<Kind | null>(null);
  /** Set while an existing tile is being dragged over the rail. */
  const overRail = useRef(false);
  /** One layout report to ignore, because it describes a tile just thrown away. */
  const skipSave = useRef(false);


  /**
   * The dead zone above the rail.
   *
   * react-grid-layout scrolls the page by itself whenever a drag comes within 50px of
   * an edge, and v2 gives nothing to turn that off. Those pixels are exactly where the
   * removal rail is, so reaching for the rail made the page run downwards instead —
   * and with the spare rows open there is always somewhere further to run to. A
   * pointer that low is aiming at the rail, not at a row below, so the page is pinned
   * until it leaves. RGL scrolls on its own animation frames without reporting a drag,
   * so a scroll listener is the only thing that sees it happen.
   */
  useEffect(() => {
    if (!moving) return;
    const el = scroller(containerRef.current);
    if (!el) return;
    let pin = el.scrollTop;
    const held = () => {
      if (overRail.current) el.scrollTop = pin;
      else pin = el.scrollTop;
    };
    el.addEventListener('scroll', held);
    return () => el.removeEventListener('scroll', held);
  }, [moving, containerRef]);


  useEffect(() => {
    if (!flash) return;
    document.querySelector(`[data-tile="${flash}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const t = setTimeout(() => setFlash(null), 1400);
    return () => clearTimeout(t);
  }, [flash]);

  // ---------------------------------------------------------- press and hold

  const held = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const cancelHold = () => {
    if (held.current) clearTimeout(held.current.timer);
    held.current = null;
  };
  const startHold = (e: React.PointerEvent) => {
    if (editing || width < NARROW || e.button !== 0) return;
    // A press on a control inside the tile is aimed at that control, not at the grid.
    if ((e.target as HTMLElement).closest('button,a,input,[role="button"],[role="slider"],[role="menu"],.no-drag')) return;
    const { clientX: x, clientY: y } = e;
    held.current = { timer: setTimeout(() => onEditing(true), HOLD_MS), x, y };
  };
  const moveHold = (e: React.PointerEvent) => {
    const h = held.current;
    // Moving means scrolling or selecting, not holding.
    if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > HOLD_SLOP) cancelHold();
  };
  useEffect(() => cancelHold, []);

  // ------------------------------------------------------------- the keyboard

  const nudge = (kind: Kind, dx: number, dy: number, resizing: boolean) => {
    if (!layout) return;
    const item = layout.find(w => w.kind === kind);
    if (!item) return;
    const [minW, maxW, minH, maxH] = LIM[kind];

    const next = resizing
      ? {
          ...item,
          w: Math.min(Math.max(item.w + dx, minW), Math.min(maxW, COLS - item.x)),
          h: Math.min(Math.max(item.h + dy, minH), maxH)
        }
      : {
          ...item,
          x: Math.min(Math.max(item.x + dx, 0), COLS - item.w),
          y: Math.max(item.y + dy, 0)
        };

    commit(resolve(layout.map(w => (w.kind === kind ? next : w)), kind));
    setLive(
      resizing
        ? `${NAMES[kind]} resized to ${next.w} by ${next.h}, ${sizeName(next.w, next.h)}`
        : `${NAMES[kind]} moved to column ${next.x + 1}, row ${next.y + 1}`
    );
  };

  const onTileKey = (kind: Kind) => (e: React.KeyboardEvent) => {
    if (!editing) return;
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]
    };
    const d = step[e.key];
    if (d) {
      e.preventDefault();
      e.stopPropagation(); // the page pages on bare arrows; a focused tile owns them
      nudge(kind, d[0], d[1], e.shiftKey);
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      remove(kind);
    }
  };

  useEffect(() => {
    if (!editing) return;
    // one layer at a time: the sheet, then the peek, then edit mode itself
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (sheet) setSheet(false);
      else if (peek) setPeek(false);
      else onEditing(false);
    };

    // Double-click the empty page to finish: the whole arrangement is on screen and
    // the Done button is not, so the obvious gesture is to click away from it. A
    // single click is not enough — that is how you dismiss a menu, not how you commit.
    const onDouble = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest('.react-grid-item, [role="dialog"], [data-edit-chrome]')) return;
      onEditing(false);
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('dblclick', onDouble);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('dblclick', onDouble);
    };
  }, [editing, sheet, peek, onEditing]);

  // ------------------------------------------------------------------ render

  /**
   * No early return while the layout loads, however much this page wants one.
   *
   * `useContainerWidth` attaches its ResizeObserver in a mount effect whose
   * dependencies never change again, so if `containerRef` is empty at that one
   * moment it quietly keeps its 1280px fallback for the life of the page. Returning
   * a bare spinner here did exactly that on every cold load: twelve columns were then
   * laid out across 1280px inside a container only ~1240px wide, so every tile came
   * out about 3% too wide. Column zero starts at zero either way, which is why the
   * left edge looked right and the rightmost column hung ~38px past the grid.
   */
  // Editing always happens on the real twelve columns: moving tiles around a layout
  // that is only a stand-in would save the stand-in.
  const narrow = mounted && width < NARROW && !editing;
  const cols = narrow ? NARROW_COLS : COLS;
  const [demo, setDemo] = useState<Demo | null>(null);
  const list = useMemo(() => demo?.layout ?? (narrow ? narrowed(layout ?? []) : (layout ?? [])), [demo, narrow, layout]);
  useEffect(() => {
    const mine = { narrow: width < NARROW, editing, layout, edit: onEditing, show: setDemo };
    stage.current = mine;
    return () => {
      if (stage.current === mine) stage.current = null;
    };
  }, [width, editing, layout, onEditing]);

  // What the grid shows: the saved layout, plus the tile being dragged in, so the
  // neighbours move out of its way while the pointer is still down.
  const shown =
    drag && slot
      ? resolve([...list, { kind: drag.kind, ...slot, w: drag.w, h: drag.h, media: 'all' as Media }], drag.kind)
      : list;

  const rgl: LayoutItem[] = shown.map(w => ({
    i: w.kind,
    x: w.x, y: w.y, w: w.w, h: w.h,
    minW: LIM[w.kind][0],
    maxW: Math.min(LIM[w.kind][1], grip ? (westward ? w.x + w.w : COLS - w.x) : room(w)),
    minH: LIM[w.kind][2], maxH: LIM[w.kind][3],
    isResizable: canResize(w.kind)
  }));

  const onLayoutChange = (next: Layout) => {
    // the tour's arrangement is only a drawing
    if (!layout || narrow || demo) return;
    // mid-drag the grid holds a tile that is not committed yet; saving it would
    // write a widget the user has not dropped
    if (drag) return;
    // RGL reports the layout the tile would have settled into, including the one just
    // thrown away. Skipping that report is only an optimisation: whichever order RGL
    // fires these in, the removal is what lands last.
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    const byKind = new Map(next.map(i => [i.i, i]));
    const merged = layout.map(w => {
      const got = byKind.get(w.kind);
      return got ? { ...w, x: got.x, y: got.y, w: got.w, h: got.h } : w;
    });
    if (shape(merged) !== shape(layout)) commit(merged);
  };

  const missing = (Object.keys(NAMES) as Kind[]).filter(k => !list.some(w => w.kind === k));
  // An empty home still gets the spare rows while editing — they are the only thing
  // there to aim the first widget at.
  // bottom(layout), not bottom(shown): a row count that holds still through a drag is
  // what lets the underlay sit it out, instead of rebuilding every cell on every move.
  // One spare row while editing, so there is always an empty row to drop into below
  // the last tile. Six of them was a screenful of nothing to scroll through; none at
  // all left a full home with nowhere to put anything, which is what a preset gives
  // you. An empty home has no tiles to take height from, so it gets the block.
  const rows = bottom(list) ? bottom(list) + (editing ? 1 : 0) : editing ? EMPTY_ROWS : 0;

  const apply = (name: string, next: Widget[]) => {
    if (layout) setApplied({ name, was: layout });
    commit(next);
  };

  return (
    <section aria-label="Home widgets">
      {editing ? (
        // the page's own side padding is taken back, so the bar runs past the tiles on both sides
        <div data-edit-chrome className="sticky top-0 z-30 -mx-8 mb-7 flex items-center gap-3.5 border-b border-ink/8 bg-ground px-8 py-3 min-[1420px]:-mx-20 min-[1420px]:px-20">
          {layout && (
            <Presets layout={layout} onPick={apply} />
          )}
          <span className="flex-1 text-[15px] leading-[1.45] text-ink/62">Drag a widget anywhere. Pull any corner to resize.</span>
          <button type="button" onClick={() => apply('Balanced', defaultLayout())} className={`${GHOST} h-10 hover:!border-white/50`}>
            Reset
          </button>
          <button type="button" onClick={() => onEditing(false)} className={`${CORAL} h-10`}>
            Done
          </button>
        </div>
      ) : (
        <div className={narrow ? 'hidden' : 'mb-4 flex min-h-10 items-center justify-end'}>
          {!narrow && (
            // the long press is a shortcut, so it is said where shortcuts are said
            <button
              type="button"
              data-tour="edit-home"
              onClick={() => onEditing(true)}
              title="Or press and hold any tile"
              className={`${GHOST} h-10 bg-ground hover:!border-white/50`}
            >
              Edit home
            </button>
          )}
        </div>
      )}

      {loadError && <Note>{loadError}</Note>}
      {saveError && <Note>{saveError}</Note>}

      <div
        ref={containerRef}
        data-tour="widgets"
        // Only an empty home needs this: the tiles give the container its height, and
        // without them it is a nought-pixel box that no drop can be over.
        // only the rows the tiles do not already account for
        style={
          rows > bottom(list)
            ? { paddingBottom: (rows - bottom(list)) * (ROW_H + GAP) }
            : undefined
        }
        className={`relative ${editing ? 'ra-editing' : ''}`}
      >
        {/* The grid under the grid: somewhere to aim. It ends where the tiles end —
            edit mode used to open six spare rows below them, which made the page
            scroll a screenful into empty space with a widget in your hand. */}
        {layout && editing && rows > 0 && mounted && <Underlay width={width} rows={rows} />}

        {/* The empty-state card is for looking at, not for editing: while edit mode is
            open the bare underlay stands in its place, or the first widget has nothing
            to land on. */}
        {!layout ? (
          <div
            aria-busy="true"
            aria-label="Loading home widgets"
            className="grid grid-cols-12"
            style={{ gap: GAP, gridAutoRows: ROW_H }}
          >
            {defaultLayout().map((w, i) => (
              <Skeleton
                key={w.kind}
                r={10}
                delay={i * 0.04}
                style={{ gridColumn: `${w.x + 1} / span ${w.w}`, gridRow: `${w.y + 1} / span ${w.h}` }}
              />
            ))}
          </div>
        ) : !layout.length && !editing ? (
          <div className="flex flex-col items-center gap-3 rounded-panel border-[1.5px] border-dashed border-white/16 px-6 py-12 text-center">
            <span className="text-title font-extrabold">Your home is empty</span>
            <span className="text-body text-white/60">Add a few widgets to get started.</span>
            <button
              type="button"
              onClick={() => {
                onEditing(true);
                setSheet(true);
              }}
              className="mt-1 h-10 cursor-pointer rounded-control bg-coral px-5 text-body font-extrabold text-ink-inverse hover:bg-coral-hover"
            >
              Add widgets
            </button>
          </div>
        ) : (
          mounted && (
            <GridLayout
              width={width}
              layout={rgl}
              gridConfig={{ cols, rowHeight: ROW_H, margin: [GAP, GAP], containerPadding: [0, 0] }}
              // free placement: gaps are kept and a drop pushes, never swaps
              // tiles float back up into whatever room opens above them, rather than
          // staying wherever a drag happened to shove them
          compactor={verticalCompactor}
              dragConfig={{ enabled: editing, cancel: '.no-drag', allowMobileScroll: true }}
              resizeConfig={{ enabled: editing, handles: HANDLES }}
              onLayoutChange={onLayoutChange}
              onDrag={(_l, _o, item, _p, e) => {
                if (!item) return;
                setMoving(item.i as Kind);
                // the last position the drag reported, not the release event, which
                // can arrive from anywhere once the button is already up
                overRail.current = lowOnScreen(e);
                setBinned(overRail.current);
              }}
              onDragStop={(_l, _o, item) => {
                if (overRail.current && item) {
                  skipSave.current = true;
                  remove(item.i as Kind);
                }
                overRail.current = false;
                setMoving(null);
                setBinned(false);
              }}
              onResizeStart={(_l, _o, _i, _p, e) => {
                // Read off react-resizable's own class name, which is not a documented
                // API. RGL has the axis — it reads `data.handle` itself — but drops it
                // before calling this, so the class is the only route to it. Verified
                // against react-grid-layout 2.4.0, hence the ~2.4.0 pin; if a rename
                // ever makes this match nothing, `room` above keeps every handle
                // working and only the pixel bound is lost. Re-check on a 2.5 bump.
                const grabbed = (e.target as HTMLElement | null)?.closest('[class*="react-resizable-handle-"]');
                const axis = grabbed && /react-resizable-handle-(nw|ne|sw|se)/.exec(grabbed.className);
                setGrip(axis ? (axis[1] as ResizeHandleAxis) : null);
              }}
              onResize={(_l, _o, item) => item && setSizing({ kind: item.i as Kind, w: item.w, h: item.h })}
              onResizeStop={() => {
                setSizing(null);
                setGrip(null);
              }}
            >
              {shown.map(w => (
                <div
                  key={w.kind}
                  data-tile={w.kind}
                  data-landing={drag?.kind === w.kind || undefined}
                  tabIndex={editing ? 0 : -1}
                  role={editing ? 'application' : undefined}
                  aria-label={editing ? `${NAMES[w.kind]}. Arrows move, shift and arrows resize` : undefined}
                  onKeyDown={onTileKey(w.kind)}
                  onPointerDown={startHold}
                  // A wheel leaves the pointer exactly where it was, so moveHold never
                  // sees it and a press held through a scroll opens edit mode.
                  onWheel={cancelHold}
                  onPointerMove={moveHold}
                  onPointerUp={cancelHold}
                  onPointerCancel={cancelHold}
                  className={`relative min-h-0 min-w-0 ${editing ? 'cursor-grab touch-none select-none' : ''}`}
                >
                  {/* Where it will land, drawn the same way the grid draws a tile being
                      moved: the ghost under the pointer is already the widget itself,
                      and a second live copy of it sitting in the grid reads as two. */}
                  {drag?.kind === w.kind || demo?.held === w.kind ? (
                    <div
                      aria-hidden
                      className="h-full w-full rounded-panel border-2 border-dashed border-coral bg-[color-mix(in_oklab,var(--color-coral)_8%,transparent)]"
                    />
                  ) : (
                  <div
                    className={`h-full w-full rounded-panel ${editing && !reduced && sizing?.kind !== w.kind ? 'ra-wiggle' : ''}`}
                    style={
                      editing
                        ? {
                            outline:
                              sizing?.kind === w.kind
                                ? '2px solid var(--color-coral)'
                                : '2px solid rgba(244,239,234,.2)',
                            outlineOffset: 2,
                            // a hash of the name, so no two tiles tick together
                            ['--wig-dur' as string]: `${520 + (hash(w.kind) % 160)}ms`,
                            ['--wig-delay' as string]: `-${hash(w.kind) % 520}ms`
                          }
                        : undefined
                    }
                  >
                    {/* In edit mode the whole tile is a drag target, so nothing inside
                        it should react to a pointer — including its own buttons. */}
                    <div className={`h-full w-full ${editing ? 'pointer-events-none' : ''}`}>
                      <Body
                        kind={w.kind}
                        ctx={ctx}
                        media={w.media}
                        age={w.age ?? AGE_DEFAULT}
                        w={sizing?.kind === w.kind ? sizing.w : w.w}
                        h={sizing?.kind === w.kind ? sizing.h : w.h}
                        seed={w.seed}
                        dials={w.dials}
                        addon={w.addon}
                        onMedia={setMedia}
                        onAge={setAge}
                        onPatch={setPatch}
                      />
                    </div>

                    {flash === w.kind && (
                      <span
                        aria-hidden
                        className="pointer-events-none absolute inset-0 rounded-panel"
                        style={{ outline: '2px solid var(--color-coral)', outlineOffset: 3 }}
                      />
                    )}

                    {editing && (
                      <button
                        type="button"
                        // stop the press here or the grid starts a drag under the button
                        onPointerDown={e => e.stopPropagation()}
                        onClick={() => remove(w.kind)}
                        aria-label={`Remove ${NAMES[w.kind]}`}
                        title="Remove"
                        className="no-drag absolute -top-3.75 left-[calc(50%-16px)] z-20 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-ink text-[#151213] transition hover:scale-110 hover:bg-coral"
                      >
                        <Close size={12} />
                      </button>
                    )}
                  </div>
                  )}

                  {sizing?.kind === w.kind ? (
                    <div
                      aria-hidden
                      className="pointer-events-none absolute -inset-1 flex items-end justify-end rounded-panel border-2 border-coral p-3"
                    >
                      <span className="flex h-7 items-center whitespace-nowrap rounded-control bg-coral px-3 text-meta font-extrabold text-ink-inverse">
                        {sizing.w} × {sizing.h} · {sizeName(sizing.w, sizing.h)}
                      </span>
                    </div>
                  ) : null}
                </div>
              ))}
            </GridLayout>
          )
        )}
      </div>

      {narrow && items.length > 0 && <p className="mt-6 text-center text-meta text-ink/62">In a wider window you can move and resize these.</p>}

      <p aria-live="polite" className="sr-only">{live}</p>

      {applied && (
        <div
          role="status"
          // clear of the round add button
          className={`${TOAST} ${editing ? 'bottom-30!' : ''}`}
        >
          {applied.name} layout applied
          <button
            type="button"
            onClick={() => {
              commit(applied.was);
              setApplied(null);
            }}
            className={UNDO}
          >
            Undo
          </button>
          <Fuse ms={4500} of={applied} />
        </div>
      )}

      {editing && !drag && !moving && (
        <AddButton
          peek={peek}
          onPeek={setPeek}
          missing={missing}
          onOpen={() => {
            setPeek(false);
            setSheet(true);
          }}
        />
      )}

      {editing && (
        <AddSheet
          open={sheet}
          missing={missing}
          picks={picks}
          onPick={(kind, size) => setPicks(p => ({ ...p, [kind]: size }))}
          onAdd={add}
          onLift={startDrag}
          dragging={drag?.kind ?? null}
          onClose={() => setSheet(false)}
        />
      )}

      {/* The ghost: the real widget at the size it will actually be, following the
          pointer. Positioned straight onto the element each move — routing a drag
          through React state would re-render the whole grid sixty times a second.
          Dressed exactly as a tile the grid is moving: the same shadow .react-grid-item
          .react-draggable-dragging wears, the same dashed outline, the same wiggle. */}
      {drag && (
        <div
          ref={ghost}
          data-ghost
          aria-hidden
          // its own layer: the ghost is a real widget at real size under a big soft
          // shadow, and repainting that on every pointer move is the whole stutter
          style={{ ...ghostSize(width, drag.w, drag.h), willChange: 'transform' }}
          className="pointer-events-none fixed left-0 top-0 z-70 rounded-panel shadow-lifted"
        >
          <div
            className={`h-full w-full overflow-hidden rounded-panel ${reduced ? '' : 'ra-wiggle'}`}
            style={{
              outline: '2px dashed rgba(255,255,255,.16)',
              outlineOffset: 3,
              ['--wig-dur' as string]: `${520 + (hash(drag.kind) % 160)}ms`,
              ['--wig-delay' as string]: `-${hash(drag.kind) % 520}ms`
            }}
          >
            <Body
              kind={drag.kind}
              ctx={ctx}
              media="all"
              age={AGE_DEFAULT}
              w={drag.w}
              h={drag.h}
              onMedia={IGNORE}
              onAge={IGNORE}
            />
          </div>
        </div>
      )}

      {/* Somewhere to put it back. Dropping outside the grid cancels anyway, but an
          edge to aim at beats aiming at "not the grid" — the same rail the details
          page uses to go back, turned on its side. */}
      {(drag || moving) && (
        <div
          aria-hidden
          style={{ height: binned ? BIN_OPEN : BIN_H }}
          className={`pointer-events-none fixed inset-x-0 bottom-0 z-60 flex items-center justify-center gap-4 border-t backdrop-blur-[14px] transition-[height,background-color,color,border-color] duration-250 ease-[cubic-bezier(.65,0,.35,1)] motion-reduce:transition-[background-color,color,border-color] ${
            binned ? 'border-coral/40 bg-coral/12 text-coral' : 'border-white/8 bg-raised/72 text-white/78'
          }`}
        >
          <svg aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 5v14M18 11l-6 6-6-6" />
          </svg>
          <span className="whitespace-nowrap text-meta font-bold ">
            {/* a new widget goes back where it came from; one already on the home goes away */}
            {moving
              ? binned
                ? `Release to remove ${NAMES[moving]}`
                : 'Drop here to remove'
              : binned
                ? 'Release to cancel'
                : 'Drop here to cancel'}
          </span>
        </div>
      )}

    </section>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-4 rounded-panel border border-coral-soft/40 bg-coral-soft/10 p-3 text-meta text-coral-soft">
      {children}
    </p>
  );
}
