/**
 * The live username check, and the full-screen picker over your own shelves.
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Cover } from '@/components/controls';
import { CORAL, EDGE } from '@/features/media/parts';
import { useDialog } from '@/components/overlay';
import { matches } from '@/features/library/search';
import { statusLabel } from '@/features/library/labels';
import type { LibraryItem } from '@/features/library/api';
import { checkName } from './data';
import type { NameCheck } from './data';
import { nameFree } from './api';

/**
 * The live "is @name free" check.
 *
 * Shape first, so a name that cannot be valid never reaches the server. A lookup
 * that fails is treated as free rather than as taken: the unique index is the real
 * boundary, and a flaky network must not be able to lock the user out of saving.
 */
export function useNameCheck(name: string, current: string): NameCheck {
  const [known, setKnown] = useState<Record<string, boolean>>({});
  const shape = checkName(name, current, null);

  useEffect(() => {
    if (!shape.askServer || name in known) return;
    const t = setTimeout(async () => {
      const free = await nameFree(name).catch(() => true);
      setKnown(k => ({ ...k, [name]: !free }));
    }, 400);
    return () => clearTimeout(t);
  }, [name, shape.askServer, known]);

  return checkName(name, current, name in known ? known[name] : null);
}

/**
 * Picking out of your own shelves: a favourite, or titles for a shelf. Not the whole
 * catalogue: both are lists of things you have an opinion on, and those are already here.
 */
export function PickPanel({ heading, items, chosen, onPick, onClose }: {
  heading: string;
  items: LibraryItem[];
  /** Already in the list being filled: shown ticked, and pressing one takes it out. */
  chosen?: ReadonlySet<number>;
  onPick: (item: LibraryItem) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const panel = useDialog(true, onClose);
  const found = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items
      .filter(i => matches(i.search, needle))
      .sort((a, b) => b.rating - a.rating || a.title.localeCompare(b.title))
      .slice(0, 90);
  }, [items, q]);

  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label={heading}
      className="fixed inset-x-0 bottom-0 top-7 z-[60] overflow-y-auto bg-ground/97 px-14 pb-20 pt-8 text-ink motion-safe:animate-[pop_.2s_ease-out] max-[1180px]:px-7"
    >
      <span className="text-[16px] font-bold text-ink/62">{heading}</span>
      <div className="mb-9 mt-2 flex items-center gap-6">
        <input
          autoFocus
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder="Search your shelves"
          aria-label="Search your shelves"
          className="min-w-0 flex-1 border-b-2 border-ink/25 bg-transparent py-3 text-[44px] font-bold tracking-[-0.03em] outline-none! placeholder:text-ink/35 focus:border-coral max-[1180px]:text-[32px]"
        />
        <button type="button" onClick={onClose} className={chosen ? CORAL : EDGE}>{chosen ? 'Done' : 'Cancel'}</button>
      </div>
      {found.length ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-x-4.5 gap-y-6">
          {found.map(i => {
            const on = chosen?.has(i.mediaId);
            return (
              <button key={i.mediaId} type="button" aria-pressed={on} onClick={() => onPick(i)} className="group min-w-0 cursor-pointer text-left">
                <Cover src={i.cover} alt={i.title} className={`aspect-3/4 w-full rounded-md transition-transform duration-300 motion-safe:group-hover:-translate-y-1.5 ${on ? 'outline-3 outline-offset-3 outline-coral' : 'ring-1 ring-ink/13'}`} />
                <span className="mt-2.5 block truncate text-[15px] font-bold" title={i.title}>{i.title}</span>
                <span className="mt-0.5 block text-[13px] text-ink/62">{i.rating ? `★ ${i.rating}` : statusLabel(i.status, i.type)}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <b className="text-[26px] tracking-[-0.02em]">{items.length ? 'Nothing on your shelves matches.' : 'Nothing to pick from yet.'}</b>
      )}
    </div>,
    document.body
  );
}
