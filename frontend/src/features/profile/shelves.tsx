/**
 * Shelves: lists you make out of your own library. The grid, one shelf open, and
 * the editor. The rules on a shelf are checked here and again by save_shelf.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Check, ChevronLeft, ChevronRight, Close, Lock, Pen, Plus } from '@/components/icons';
import { Cover } from '@/components/controls';
import { useDialog } from '@/components/overlay';
import { matches } from '@/features/library/search';
import { STATUS } from '@/features/library/shelf';
import { statusLabel } from '@/features/library/labels';
import type { LibraryItem, MediaType } from '@/features/library/api';
import type { Shelf } from './api';
import { Dot } from './main';
import { CORAL_BTN, OUTLINE } from './sidebar';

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

const kinds = (items: ShelfItem[]) => (['game', 'movie', 'book'] as MediaType[]).filter(t => items.some(i => i.type === t));
const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(.2,.8,.2,1)';

// ------------------------------------------------------------------------ grid

export function ShelfGrid({ shelves, mine, hidden, onOpen, onNew }: {
  shelves: Shelf[];
  mine: boolean;
  hidden: number;
  onOpen: (s: Shelf) => void;
  /** A blank shelf, or one started from an idea. */
  onNew: (seed?: { name: string; description: string }) => void;
}) {
  const fresh = mine && !shelves.length;
  const ideas: [string, string][] = [
    ['All-time comfort picks', 'The things you go back to when you need them.'],
    [`Best of ${new Date().getFullYear()}`, 'Your favourites from this year, ranked.'],
    ['Up next', 'What you want to get to soon.']
  ];
  return (
    <div className="flex flex-col gap-4">
      {!shelves.length && !mine && <p className="py-10 text-center text-[15px] text-white/55">No shelves yet.</p>}
      {fresh && (
        <div className="mb-1 flex flex-col gap-1.5 animate-[stIn_.35s_ease-out_both] motion-reduce:animate-none">
          <h3 className="m-0 text-[22px] font-extrabold tracking-[-0.01em]">Make your first shelf</h3>
          <p className="m-0 max-w-150 text-[15px] leading-[1.6] text-white/70">
            Shelves are lists you put together yourself. Mix games, movies and books, drag them into any order, and keep each shelf on your profile or private. Start blank or borrow an idea.
          </p>
        </div>
      )}
      <div className="grid gap-4.5 [grid-template-columns:repeat(auto-fill,minmax(230px,1fr))]">
        {shelves.map(s => (
          <button key={s.id} type="button" onClick={() => onOpen(s)}
                  className="group flex cursor-pointer flex-col gap-3 rounded-[14px] border border-white/7 bg-[#141012] p-4 text-left hover:border-white/20 focus-visible:outline-2 focus-visible:outline-white">
            <span aria-hidden className="relative block h-[136px] w-[192px] max-w-full">
              {[0, 1, 2].map(n => {
                const it = s.items[n];
                const spread = n === 1 ? '' : n === 0 ? 'group-hover:-translate-x-2 group-hover:-rotate-3' : 'group-hover:translate-x-2 group-hover:rotate-3';
                return (
                  <span key={n} className={`absolute top-0 w-24 transition-transform duration-200 motion-reduce:transition-none ${spread}`}
                        style={{ left: n * 48, top: n === 1 ? 0 : 6, zIndex: n === 1 ? 2 : 1 }}>
                    {it ? <Cover src={it.cover} alt="" className="aspect-3/4 w-full rounded-md shadow-[0_6px_16px_rgba(0,0,0,.45)]" />
                        : <span className="block aspect-3/4 w-full rounded-md border border-dashed border-white/12 bg-white/3" />}
                  </span>
                );
              })}
            </span>
            <span className="flex items-center gap-1.5 text-[16px] font-extrabold">
              <span className="truncate">{s.name}</span>
              {s.private && <Lock size={13} className="shrink-0 text-white/55" />}
            </span>
            <span className="flex items-center gap-1.5 text-[13px] text-white/55">
              {kinds(s.items).map(t => <Dot key={t} type={t} />)}
            </span>
          </button>
        ))}
        {mine && (
          <button type="button" onClick={() => onNew()}
                  className="flex min-h-50 cursor-pointer flex-col items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-dashed border-white/18 text-[15px] font-bold text-white/65 hover:border-white/35 hover:text-white">
            <Plus size={18} /> New shelf
          </button>
        )}
        {fresh && ideas.map(([name, description]) => (
          <button key={name} type="button" onClick={() => onNew({ name, description })} aria-label={`Start a shelf called ${name}`}
                  className="flex cursor-pointer flex-col gap-3.5 rounded-[14px] border-[1.5px] border-dashed border-white/16 p-4 text-left transition-colors hover:border-white/40 hover:bg-white/3 focus-visible:outline-2 focus-visible:outline-white animate-[stIn_.35s_ease-out_both] motion-reduce:animate-none">
            <span aria-hidden className="flex h-24 items-end gap-1.5">
              <i className="w-7 rounded-[3px] opacity-40" style={{ height: 80, background: '#5B9BFF' }} />
              <i className="w-7 rounded-[3px] opacity-40" style={{ height: 96, background: '#FF8A3D' }} />
              <i className="w-7 rounded-[3px] opacity-40" style={{ height: 70, background: '#B57BFF' }} />
              <i className="w-7 rounded-[3px] border-[1.5px] border-dashed border-white/25" style={{ height: 88 }} />
            </span>
            <span className="flex flex-col gap-1">
              <span className="text-[16px] font-extrabold">{name}</span>
              <span className="text-[13px] leading-[1.4] text-white/55">{description}</span>
            </span>
          </button>
        ))}
      </div>
      {hidden > 0 && <p className="m-0 text-[13px] text-white/45">{hidden} private {hidden === 1 ? 'shelf isn’t' : 'shelves aren’t'} shown.</p>}
    </div>
  );
}

// ----------------------------------------------------------------- one shelf

const BACK = 'flex w-fit cursor-pointer items-center gap-1 text-[14px] font-bold text-white/65 hover:text-white';

export function ShelfView({ shelf, mine, onBack, onEdit, onOpen }: {
  shelf: Shelf;
  mine: boolean;
  onBack: () => void;
  onEdit: () => void;
  onOpen: (type: MediaType, id: number) => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      <button type="button" onClick={onBack} className={BACK}><ChevronLeft size={16} /> All shelves</button>
      <div className="flex items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h2 className="m-0 flex items-center gap-2.5 text-[28px] font-extrabold">
            {shelf.name}
            {shelf.private && <span className="flex items-center gap-1 text-[13px] font-bold text-white/55"><Lock size={12} /> Private</span>}
          </h2>
          {shelf.description && <p className="m-0 text-[15px] text-white/65">{shelf.description}</p>}
        </div>
        {mine && <button type="button" onClick={onEdit} className={OUTLINE}><Pen size={14} /> Edit shelf</button>}
      </div>
      {!shelf.items.length ? (
        <p className="py-10 text-center text-[15px] text-white/55">Nothing on this shelf yet.</p>
      ) : (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(120px,1fr))]">
          {shelf.items.map(i => (
            <button key={i.mediaId} type="button" onClick={() => onOpen(i.type, i.mediaId)} className="flex cursor-pointer flex-col gap-2 text-left">
              <Cover src={i.cover} alt={i.title} className="aspect-3/4 w-full rounded-lg" />
              <span className="flex min-w-0 items-center gap-1.5 text-[13px] font-bold"><Dot type={i.type} /><span className="truncate">{i.title}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------------- editor

export function ShelfEditor({ start, library, onCancel, onSave, onDelete }: {
  start: ShelfDraft;
  library: LibraryItem[];
  onCancel: () => void;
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
  const clearAll = () => tiles.current.forEach(el => { el.style.transform = ''; });
  const follow = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g) return;
    if (!g.on) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 4) return;
      g.on = true;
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
    const el = tiles.current.get(g.id)!;
    const from = el.style.transform;
    clearAll();
    if (!reduced() && from) {
      el.animate([{ transform: from }, { transform: 'none' }], { duration: 260, easing: EASE }).finished
        .finally(() => setLifted(null));
    } else setLifted(null);
  };

  const save = async () => {
    setTried(true);
    if (why) return setErr(why);
    setBusy(true);
    setErr('');
    try {
      await onSave({ ...d, name: d.name.trim(), description: d.description.trim() });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save the shelf.');
      setBusy(false);
    }
  };

  const ARROW = 'flex h-6.5 w-6.5 cursor-pointer items-center justify-center rounded-md bg-scrim/75 hover:bg-scrim disabled:cursor-default disabled:opacity-30';
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <span className="flex-1 text-[11px] font-extrabold tracking-[0.12em] text-white/50">{isNew ? 'NEW SHELF' : 'EDITING SHELF'}</span>
        <button type="button" onClick={onCancel} className={OUTLINE}>Cancel</button>
        <button type="button" onClick={() => void save()} aria-disabled={busy} className={CORAL_BTN}>{busy ? 'Saving…' : 'Save shelf'}</button>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-70 flex-1 flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="sr-only">Name</span>
            <input value={d.name} maxLength={SHELF_NAME_MAX} placeholder="Shelf name" aria-invalid={nameBad} aria-describedby="shelf-name-msg"
                   onChange={e => setD({ ...d, name: e.target.value })}
                   className={`h-12 rounded-[10px] border bg-white/4 px-3 text-[22px] font-extrabold text-white outline-none focus:bg-white/6 ${nameBad ? 'border-[rgba(255,113,113,.7)]' : 'border-white/16'}`} />
            <span id="shelf-name-msg" className="min-h-4 text-[12px] font-bold text-[#FF9A9A]">{nameBad ? 'Give the shelf a name.' : ''}</span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="flex justify-between text-meta font-bold text-white/70">
              <span>Description <span className="font-normal text-white/45">(optional)</span></span>
              <span className="tabular-nums text-white/50">{d.description.length} / {SHELF_DESC_MAX}</span>
            </span>
            <textarea rows={2} value={d.description} maxLength={SHELF_DESC_MAX} onChange={e => setD({ ...d, description: e.target.value })}
                      className="resize-y rounded-[10px] border border-white/16 bg-white/4 px-3 py-2.5 text-[15px] text-white outline-none focus:bg-white/6" />
          </label>
        </div>
        <div role="radiogroup" aria-label="Who can see it" className="flex w-65 flex-col gap-2">
          {([[false, 'Visible on your profile', 'Follows your profile setting.'], [true, 'Private', 'Only you can see it.']] as const).map(([v, label, help]) => {
            const on = d.private === v;
            return (
              <button key={label} type="button" role="radio" aria-checked={on} onClick={() => setD({ ...d, private: v })}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-[10px] border p-3 text-left focus-visible:outline-2 focus-visible:outline-white ${on ? 'border-white/40 bg-white/5' : 'border-white/12 hover:border-white/25'}`}>
                <span aria-hidden className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2" style={{ borderColor: on ? 'var(--color-coral)' : 'rgba(255,255,255,.4)' }}>
                  {on && <span className="h-1.5 w-1.5 rounded-full bg-coral" />}
                </span>
                <span className="flex flex-col gap-0.5"><span className="text-[14px] font-extrabold">{label}</span><span className="text-[13px] text-white/60">{help}</span></span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="relative grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(120px,1fr))]">
        {d.items.map((i, n) => (
          <div
            key={i.mediaId}
            data-tile={i.mediaId}
            ref={el => { if (el) tiles.current.set(i.mediaId, el); else tiles.current.delete(i.mediaId); }}
            onPointerDown={e => {
              if ((e.target as HTMLElement).closest('button')) return;
              const r = e.currentTarget.getBoundingClientRect();
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { id: i.mediaId, x: e.clientX, y: e.clientY, ox: e.clientX - r.left, oy: e.clientY - r.top, on: false };
            }}
            onPointerMove={follow}
            onPointerUp={drop}
            onPointerCancel={drop}
            className="group relative flex touch-none select-none flex-col gap-2"
            style={lifted === i.mediaId ? { zIndex: 20, cursor: 'grabbing' } : { cursor: 'grab' }}
          >
            <Cover src={i.cover} alt={i.title}
                   className={`pointer-events-none aspect-3/4 w-full rounded-lg ${lifted === i.mediaId ? 'shadow-[0_22px_40px_rgba(0,0,0,.6)]' : ''}`} />
            {lifted === null && (
              <>
                <button type="button" aria-label={`Remove ${i.title}`} onClick={() => change(d.items.filter(x => x.mediaId !== i.mediaId))}
                        className="absolute right-1.5 top-1.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-scrim/75 hover:bg-scrim">
                  <Close size={12} />
                </button>
                <span className="absolute left-1.5 top-1.5 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                  <button type="button" aria-label={`Move ${i.title} earlier`} disabled={n === 0} onClick={() => move(n, n - 1)} className={ARROW}><ChevronLeft size={14} /></button>
                  <button type="button" aria-label={`Move ${i.title} later`} disabled={n === d.items.length - 1} onClick={() => move(n, n + 1)} className={ARROW}><ChevronRight size={14} /></button>
                </span>
              </>
            )}
            <span className={`flex min-w-0 items-center gap-1.5 text-[13px] font-bold transition-opacity ${lifted === i.mediaId ? 'opacity-0' : ''}`}>
              <Dot type={i.type} /><span className="truncate">{i.title}</span>
            </span>
          </div>
        ))}
        <button type="button" onClick={() => setAdding(a => !a)} aria-expanded={adding}
                className="flex aspect-3/4 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-[1.5px] border-dashed border-white/20 text-[14px] font-bold text-white/60 hover:border-white/40 hover:text-white">
          <Plus size={16} /> Add
        </button>
      </div>

      {adding && <LibraryPicker library={library} chosen={new Set(d.items.map(i => i.mediaId))} onToggle={toggle} onDone={() => setAdding(false)} />}

      {err && <p className="m-0 text-meta font-bold text-[#FF9A9A]">{err}</p>}

      <button type="button" onClick={() => (isNew ? onCancel() : setConfirm(true))}
              className={`${OUTLINE} w-fit border-[#FF9A9A]/45 text-[#FF9A9A] hover:border-[#FF9A9A]`}>
        Delete shelf
      </button>

      {confirm && <DeleteDialog name={start.name} onCancel={() => setConfirm(false)} onDelete={onDelete} />}
    </div>
  );
}

function DeleteDialog({ name, onCancel, onDelete }: { name: string; onCancel: () => void; onDelete: () => void }) {
  const panel = useDialog(true, onCancel);
  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center bg-[rgba(5,4,4,.7)] p-6">
      <div ref={panel} role="alertdialog" aria-modal="true" aria-labelledby="del-shelf" aria-describedby="del-shelf-body"
           className="flex w-105 flex-col gap-4 rounded-2xl border border-white/12 bg-[#161214] p-6 text-white shadow-panel">
        <h2 id="del-shelf" className="m-0 text-[20px] font-extrabold">Delete “{name}”?</h2>
        <p id="del-shelf-body" className="m-0 text-[14px] text-white/70">The shelf goes away. Your ratings and diary stay as they are.</p>
        <div className="flex justify-end gap-2.5">
          <button type="button" onClick={onCancel} className={OUTLINE}>Cancel</button>
          <button type="button" onClick={onDelete} className={CORAL_BTN}>Delete</button>
        </div>
      </div>
    </div>
  );
}

// -------------------------------------------------------------- + Add picker

const STATUS_FILTER = [['any', 'Any status'], [STATUS.notStarted, 'Want'], [STATUS.inProgress, 'In progress'], [STATUS.finished, 'Finished']] as const;
const STATUS_COLOUR: Record<string, string> = { [STATUS.notStarted]: 'rgba(255,255,255,.6)', [STATUS.inProgress]: '#9CC3FF', [STATUS.finished]: '#7BDCA0' };
const TYPE_FILTER = [['all', 'All'], ['game', 'Games'], ['movie', 'Movies'], ['book', 'Books']] as const;

function LibraryPicker({ library, chosen, onToggle, onDone }: {
  library: LibraryItem[];
  chosen: Set<number>;
  onToggle: (i: LibraryItem) => void;
  onDone: () => void;
}) {
  const [q, setQ] = useState('');
  const [type, setType] = useState<(typeof TYPE_FILTER)[number][0]>('all');
  const [status, setStatus] = useState<(typeof STATUS_FILTER)[number][0]>('any');
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return library
      .filter(i => (type === 'all' || i.type === type) && (status === 'any' || i.status === status) && matches(i.search, needle))
      .sort((a, b) => Number(b.status === STATUS.notStarted) - Number(a.status === STATUS.notStarted) || a.title.localeCompare(b.title));
  }, [library, q, type, status]);
  const seg = (on: boolean) => `h-7.5 cursor-pointer rounded-md px-2.5 text-[13px] font-bold ${on ? 'bg-white text-ground' : 'text-white/65 hover:text-white'}`;

  return (
    <section aria-label="Add from your library" className="flex flex-col gap-3 rounded-[14px] bg-[#141012] p-4"
             onKeyDown={e => e.key === 'Escape' && onDone()}>
      <div className="flex gap-2.5">
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search your library"
               className="h-10 flex-1 rounded-[10px] border border-white/16 bg-white/4 px-3 text-[14px] text-white outline-none focus:bg-white/6" />
        <button type="button" onClick={onDone} className={OUTLINE}>Done</button>
      </div>
      <div className="flex flex-wrap gap-4">
        <div role="group" aria-label="Type" className="flex gap-0.5">
          {TYPE_FILTER.map(([v, l]) => <button key={v} type="button" aria-pressed={type === v} onClick={() => setType(v)} className={seg(type === v)}>{l}</button>)}
        </div>
        <div role="group" aria-label="Status" className="flex gap-0.5">
          {STATUS_FILTER.map(([v, l]) => <button key={v} type="button" aria-pressed={status === v} onClick={() => setStatus(v)} className={seg(status === v)}>{l}</button>)}
        </div>
      </div>
      {!list.length ? (
        <p className="py-6 text-center text-[14px] text-white/55">Nothing in your library matches.</p>
      ) : (
        <div className="grid max-h-90 gap-1.5 overflow-y-auto scrollbar-thin [grid-template-columns:repeat(auto-fill,minmax(250px,1fr))]">
          {list.map(i => {
            const on = chosen.has(i.mediaId);
            return (
              <div key={i.mediaId} className={`flex items-center gap-2.5 rounded-lg p-1.5 ${on ? 'bg-coral/10' : ''}`}>
                <Cover src={i.cover} alt="" className="aspect-3/4 w-7.5 shrink-0 rounded-[3px]" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[14px] font-bold">{i.title}</span>
                  <span className="flex items-center gap-1.5 text-[12px]" style={{ color: STATUS_COLOUR[i.status] ?? 'rgba(255,255,255,.5)' }}>
                    <Dot type={i.type} /> {statusLabel(i.status, i.type)}
                  </span>
                </span>
                <button type="button" aria-pressed={on} aria-label={`${on ? 'Remove' : 'Add'} ${i.title}`} onClick={() => onToggle(i)}
                        className={`flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full ${on ? 'bg-coral text-ink-inverse' : 'border border-white/35 hover:border-white'}`}>
                  {on ? <Check size={12} /> : <Plus size={12} />}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
