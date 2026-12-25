/**
 * Shelves: lists you make out of your own library. The grid, one shelf open, and
 * the editor. The rules on a shelf are checked here and again by save_shelf.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Lock } from '@/components/icons';
import { Cover, LINK, SMALL } from '@/components/controls';
import { useDialog } from '@/components/overlay';
import { CORAL, EDGE } from '@/features/media/parts';
import type { LibraryItem, MediaType } from '@/features/library/api';
import type { Shelf } from './api';
import { PickPanel } from './edit';
import { PANEL } from './safetyUi';
import { Nothing, ROW6, TYPE_NAME, Tile } from './main';
import { NO_MENU } from '@/features/library/menuTag';

export const SHELF_NAME_MAX = 40;
export const SHELF_DESC_MAX = 140;
export type ShelfItem = Shelf['items'][number];
export type ShelfDraft = { id: number | null; name: string; description: string; private: boolean; items: ShelfItem[] };

/** Why a shelf can't be saved yet, or '' when it can. Mirrors save_shelf. */
export function shelfProblem(d: Pick<ShelfDraft, 'name' | 'description'>) {
  if (!d.name.trim()) return 'Give the shelf a name.';
  if (d.name.trim().length > SHELF_NAME_MAX) return `Keep the name under ${SHELF_NAME_MAX} characters.`;
  if (d.description.trim().length > SHELF_DESC_MAX) return `Keep the description under ${SHELF_DESC_MAX} characters.`;
  return '';
}

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(.2,.8,.2,1)';

// ------------------------------------------------------------------------ grid

const DIM = 'text-ink/62';
const CARD = 'group flex min-w-0 cursor-pointer flex-col gap-1 text-left';
/** Covers fanned out left to right, the first one whole. */
const FAN = ['', 'group-hover:translate-x-1.5', 'group-hover:translate-x-3', 'group-hover:translate-x-[18px]'];

export function ShelfGrid({ shelves, mine, username, hidden, onOpen, onNew }: {
  shelves: Shelf[];
  mine: boolean;
  username: string;
  hidden: number;
  onOpen: (s: Shelf) => void;
  onNew: () => void;
}) {
  return (
    <div className="pt-7.5">
      {!shelves.length && !mine && <Nothing title="No shelves yet">{username} hasn’t made any.</Nothing>}
      <div className="grid grid-cols-3 gap-x-7 gap-y-9">
        {shelves.map(s => (
          <button key={s.id} type="button" onClick={() => onOpen(s)} className={CARD}>
            <span aria-hidden className="relative block aspect-31/20 w-full overflow-hidden">
              {s.items.slice(0, 4).map((it, n) => (
                <span key={it.mediaId} className={`absolute top-0 h-full transition-transform duration-300 motion-reduce:transition-none ${FAN[n]}`}
                      style={{ left: `${n * 17.2}%`, zIndex: 4 - n }}>
                  <Cover src={it.cover} alt={it.title} className="aspect-3/4 h-full rounded-control outline-3 outline-ground" />
                </span>
              ))}
              {!s.items.length && <i className="absolute inset-0 rounded-card border-2 border-dashed border-ink/20" />}
            </span>
            <span className="mt-3 flex min-w-0 items-center gap-1.5 text-[18px] font-bold">
              <span className="truncate">{s.name}</span>
              <span className={`shrink-0 text-[15px] font-semibold ${DIM}`}>{s.items.length} {s.items.length === 1 ? 'title' : 'titles'}</span>
              {s.private && <span role="img" aria-label="Private" className={DIM}><Lock size={13} /></span>}
            </span>
            <span className={`truncate text-[15px] ${DIM}`}>{s.description}</span>
          </button>
        ))}
        {mine && (
          <button type="button" onClick={onNew} className={CARD}>
            <span aria-hidden className="flex aspect-31/20 w-full items-center justify-center rounded-card border-2 border-dashed border-ink/20 text-[46px] font-light transition-colors group-hover:border-ink/45">+</span>
            <b className="mt-3 text-[18px]">New shelf</b>
            <span className={`text-[15px] ${DIM}`}>Mix games, movies and books any way you like.</span>
          </button>
        )}
      </div>
      {hidden > 0 && <p className={`mt-8 text-[14px] ${DIM}`}>{hidden} private {hidden === 1 ? 'shelf isn’t' : 'shelves aren’t'} shown.</p>}
    </div>
  );
}

// ----------------------------------------------------------------- one shelf

/** Someone else's shelf. Your own opens straight in the editor below. */
export function ShelfView({ shelf, onBack, onOpen }: { shelf: Shelf; onBack: () => void; onOpen: (type: MediaType, id: number) => void }) {
  return (
    <div className="pt-7">
      <button type="button" onClick={onBack} className={LINK}>‹ All shelves</button>
      <h2 className="mt-3.5 text-[46px] font-bold leading-[1.1] tracking-[-0.03em] [overflow-wrap:anywhere] max-[1180px]:text-[34px]">{shelf.name}</h2>
      {shelf.description && <p className="mt-1.5 text-[17px]">{shelf.description}</p>}
      {shelf.items.length ? (
        <div className={`${ROW6} mt-7.5`}>{shelf.items.map(i => <Tile key={i.mediaId} item={i} sub={TYPE_NAME[i.type]} onOpen={onOpen} />)}</div>
      ) : (
        <Nothing title="Nothing on this shelf yet">Come back later.</Nothing>
      )}
    </div>
  );
}

// -------------------------------------------------------------------- editor

/** Your shelf, always editable. Nothing is kept until Save, which shows once something changed. */
export function ShelfEditor({ start, library, onBack, onOpen, onSave, onDelete }: {
  start: ShelfDraft;
  library: LibraryItem[];
  onBack: () => void;
  onOpen: (type: MediaType, id: number) => void;
  /** Resolves once saved; rejects with the server's reason. */
  onSave: (d: ShelfDraft) => Promise<void>;
  onDelete: () => void;
}) {
  const [d, setD] = useState(start);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [lifted, setLifted] = useState<number | null>(null);
  const isNew = d.id === null;
  const why = shelfProblem(d);
  const nameBad = tried && !d.name.trim();
  const changed = isNew || JSON.stringify(d) !== JSON.stringify(start);

  // ---- FLIP: measure, change, then slide every tile from where it was
  const tiles = useRef(new Map<number, HTMLElement>());
  const before = useRef<Map<number, DOMRect> | null>(null);
  const skip = useRef<number | null>(null);
  const change = (next: ShelfItem[], keep?: number) => {
    if (!reduced()) {
      before.current = new Map([...tiles.current].map(([id, el]) => [id, el.getBoundingClientRect()]));
      skip.current = keep ?? null;
    }
    flushSync(() => setD(x => ({ ...x, items: next })));
  };
  useLayoutEffect(() => {
    const was = before.current;
    if (!was) return;
    before.current = null;
    for (const [id, el] of tiles.current) {
      if (id === skip.current) continue;
      const a = was.get(id);
      const b = el.getBoundingClientRect();
      if (!a) {
        el.animate([{ opacity: 0, transform: 'scale(.85)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: EASE });
        continue;
      }
      const dx = a.left - b.left, dy = a.top - b.top;
      if (dx || dy) el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 280, easing: EASE });
    }
  });

  const move = (from: number, to: number, keep?: number) => {
    if (to < 0 || to >= d.items.length || from === to) return;
    const next = [...d.items];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it);
    change(next, keep);
  };
  const toggle = (it: LibraryItem) => {
    const on = d.items.some(i => i.mediaId === it.mediaId);
    change(on ? d.items.filter(i => i.mediaId !== it.mediaId)
              : [...d.items, { mediaId: it.mediaId, title: it.title, type: it.type, cover: it.cover }]);
  };

  // ---- drag: pointer events, transform written straight to the element
  const drag = useRef<{ id: number; x: number; y: number; ox: number; oy: number; on: boolean } | null>(null);
  const dropped = useRef(false);
  const clearAll = () => tiles.current.forEach(el => { el.style.transform = ''; });
  const follow = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g) return;
    if (!g.on) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 4) return;
      g.on = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setLifted(g.id);
    }
    clearAll();
    const el = tiles.current.get(g.id)!;
    const r = el.getBoundingClientRect();
    el.style.transform = `translate(${e.clientX - g.ox - r.left}px,${e.clientY - g.oy - r.top}px) scale(1.06) rotate(-2deg)`;
    // which slot the pointer is in, from layout positions (offsetLeft/Top ignore the
    // FLIP transforms), so a cover mid-slide can't be hit and any slot can be revisited
    const grid = el.parentElement!.getBoundingClientRect();
    const px = e.clientX - grid.left, py = e.clientY - grid.top;
    const to = d.items.findIndex(i => {
      const t = tiles.current.get(i.mediaId);
      return !!t && px >= t.offsetLeft && px < t.offsetLeft + t.offsetWidth && py >= t.offsetTop && py < t.offsetTop + t.offsetHeight;
    });
    const from = d.items.findIndex(i => i.mediaId === g.id);
    if (to < 0 || to === from) return;
    move(from, to, g.id);
    // the dragged tile moved in the grid: put it back under the pointer at once
    clearAll();
    const r2 = el.getBoundingClientRect();
    el.style.transform = `translate(${e.clientX - g.ox - r2.left}px,${e.clientY - g.oy - r2.top}px) scale(1.06) rotate(-2deg)`;
  };
  const drop = () => {
    const g = drag.current;
    drag.current = null;
    if (!g?.on) return;
    dropped.current = true;
    setTimeout(() => { dropped.current = false; }, 50);
    const el = tiles.current.get(g.id)!;
    const from = el.style.transform;
    clearAll();
    if (!reduced() && from) {
      el.animate([{ transform: from }, { transform: 'none' }], { duration: 260, easing: EASE }).finished
        .finally(() => setLifted(null));
    } else setLifted(null);
  };

  const save = async () => {
    if (busy) return;
    setTried(true);
    if (why) return setErr(why);
    setBusy(true);
    setErr('');
    try {
      await onSave({ ...d, name: d.name.trim(), description: d.description.trim() });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save the shelf.');
    } finally {
      setBusy(false);
    }
  };

  const BARE = 'block w-full border-b border-transparent bg-transparent outline-none! transition-colors placeholder:text-ink/35 focus:border-coral';
  return (
    <div className="pt-7">
      <button type="button" onClick={onBack} className={LINK}>‹ All shelves</button>
      <div className="mb-7.5 mt-3.5 flex flex-wrap items-end gap-3">
        <div className="min-w-75 flex-1">
          <input value={d.name} maxLength={SHELF_NAME_MAX} placeholder="Shelf name" aria-label="Shelf name" aria-invalid={nameBad} aria-describedby="shelf-msg"
                 autoFocus={isNew} onChange={e => setD({ ...d, name: e.target.value })}
                 className={`${BARE} text-[46px] font-bold leading-[1.2] tracking-[-0.03em] max-[1180px]:text-[34px]`} />
          <input value={d.description} maxLength={SHELF_DESC_MAX} placeholder="Add a short description" aria-label="Shelf description"
                 onChange={e => setD({ ...d, description: e.target.value })} className={`${BARE} py-1.5 text-[17px]`} />
        </div>
        <label className="mr-2 flex h-10 cursor-pointer items-center gap-2.5 text-[14px] font-bold">
          <input type="checkbox" className="ckb" checked={d.private} onChange={e => setD({ ...d, private: e.target.checked })} />
          Only I can see it
        </label>
        {!isNew && <button type="button" onClick={() => setConfirm(true)} className={EDGE}>Delete shelf</button>}
        <button type="button" onClick={() => setAdding(true)} className={changed ? EDGE : CORAL}>Add titles</button>
        {changed && (
          <button type="button" onClick={() => void save()} aria-disabled={busy} className={CORAL}>{busy ? 'Saving…' : 'Save shelf'}</button>
        )}
      </div>
      <p id="shelf-msg" role="alert" className="text-[14px] font-bold text-coral-soft empty:hidden [&:not(:empty)]:-mt-4 [&:not(:empty)]:mb-5">{err}</p>

      {!d.items.length && <Nothing title="Nothing on this shelf yet">Press Add titles to fill it from your library.</Nothing>}
      <div {...NO_MENU} className={`${ROW6} relative`}>
        {d.items.map((i, n) => (
          <div
            key={i.mediaId}
            data-tile={i.mediaId}
            ref={el => { if (el) tiles.current.set(i.mediaId, el); else tiles.current.delete(i.mediaId); }}
            onPointerDown={e => {
              if ((e.target as HTMLElement).closest('[data-acts]')) return;
              const r = e.currentTarget.getBoundingClientRect();
              drag.current = { id: i.mediaId, x: e.clientX, y: e.clientY, ox: e.clientX - r.left, oy: e.clientY - r.top, on: false };
            }}
            onPointerMove={follow}
            onPointerUp={drop}
            onPointerCancel={drop}
            // letting go after a drag is not a press on the cover
            onClickCapture={e => { if (dropped.current) { e.stopPropagation(); dropped.current = false; } }}
            onDragStart={e => e.preventDefault()}
            className="group relative min-w-0 touch-none select-none"
            style={lifted === i.mediaId ? { zIndex: 20, cursor: 'grabbing' } : undefined}
          >
            <Tile item={i} sub={TYPE_NAME[i.type]} onOpen={onOpen} />
            <span data-acts className="mt-2.5 flex gap-1.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
              <button type="button" aria-label={`Move ${i.title} earlier`} disabled={n === 0} onClick={() => move(n, n - 1)} className={`${SMALL} px-3 disabled:opacity-35`}>‹</button>
              <button type="button" aria-label={`Move ${i.title} later`} disabled={n === d.items.length - 1} onClick={() => move(n, n + 1)} className={`${SMALL} px-3 disabled:opacity-35`}>›</button>
              <button type="button" aria-label={`Remove ${i.title}`} onClick={() => change(d.items.filter(x => x.mediaId !== i.mediaId))} className={SMALL}>Remove</button>
            </span>
          </div>
        ))}
      </div>

      {adding && (
        <PickPanel heading={`Add to ${d.name.trim() || 'your new shelf'}`} items={library} chosen={new Set(d.items.map(i => i.mediaId))}
                   onPick={toggle} onClose={() => setAdding(false)} />
      )}
      {confirm && <DeleteDialog name={start.name} onCancel={() => setConfirm(false)} onDelete={onDelete} />}
    </div>
  );
}

function DeleteDialog({ name, onCancel, onDelete }: { name: string; onCancel: () => void; onDelete: () => void }) {
  const panel = useDialog(true, onCancel);
  return (
    <div className="fixed inset-x-0 bottom-0 top-7 z-60 flex items-center justify-center bg-scrim/70 p-4">
      <div ref={panel} role="alertdialog" aria-modal="true" aria-labelledby="del-shelf" aria-describedby="del-shelf-body" className={PANEL} style={{ width: 460 }}>
        <h2 id="del-shelf" className="text-[26px] font-bold tracking-[-0.02em]">Delete “{name}”?</h2>
        <p id="del-shelf-body" className="text-[16px] leading-normal text-ink/78">The shelf goes away. Your ratings and diary stay as they are.</p>
        <div className="flex justify-end gap-2.5">
          <button type="button" onClick={onCancel} className={EDGE}>Cancel</button>
          <button type="button" onClick={onDelete} className={CORAL}>Delete</button>
        </div>
      </div>
    </div>
  );
}
