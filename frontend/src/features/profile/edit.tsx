/**
 * The live username check and the favourite picker, used by the profile editor.
 */
import { useEffect, useMemo, useState } from 'react';
import { QUIET, Cover } from '@/components/controls';
import { useDialog } from '@/components/overlay';
import { matches } from '@/features/library/search';
import type { LibraryItem, MediaType } from '@/features/library/api';
import { checkName } from './data';
import type { NameCheck } from './data';
import { nameFree } from './api';
import { KINDS } from './parts';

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

const FIELD =
  'w-full rounded-card border bg-white/4 text-white outline-none transition-colors focus:bg-white/6 focus:border-coral';

/**
 * Picking a favourite, out of your own shelves.
 *
 * Not out of the whole catalogue: a Top 4 is four things you have an opinion on,
 * and anything you have an opinion on is already shelved. It also means the cover
 * and the title are in hand rather than needing a catalogue write first.
 */
export function PickPanel({
  kind, items, taken, onPick, onClose
}: {
  /** null: any type, but only things you've rated (the sidebar profile's favourites). */
  kind: MediaType | null;
  items: LibraryItem[];
  /** Already in this column, so it cannot be picked twice. */
  taken: number[];
  onPick: (item: LibraryItem) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const panel = useDialog(true, onClose);
  const one = kind ? KINDS.find(k => k[0] === kind)![2] : 'thing';

  const found = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items
      .filter(i => (kind ? i.type === kind : i.rating > 0) && !taken.includes(i.mediaId) && matches(i.search, needle))
      .slice(0, 60);
  }, [items, kind, taken, q]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-scrim/70 p-6 backdrop-blur-[6px]">
      <div
        ref={panel}
        role="dialog"
        aria-label={kind ? `Pick a favourite ${one}` : 'Pick a favourite'}
        className="flex max-h-[70vh] w-full max-w-130 flex-col gap-3 rounded-panel border border-white/12 bg-raised p-4 shadow-lifted"
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-lead font-extrabold">{kind ? `Pick a favourite ${one}` : 'Pick a favourite'}</span>
          <button type="button" onClick={onClose} className={QUIET}>
            Cancel
          </button>
        </div>
        <input
          autoFocus
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder={kind ? `Search your ${one}s` : 'Search what you’ve rated'}
          className={`${FIELD} h-10 border-white/16 px-3 text-body`}
        />
        {!found.length ? (
          <p className="py-8 text-center text-body text-white/55">
            {items.some(i => (kind ? i.type === kind : i.rating > 0))
              ? 'Nothing left to pick here.'
              : kind ? `Shelve a ${one} first and it can go in your Top 4.` : 'Rate something first and it can be a favourite.'}
          </p>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto scrollbar-thin">
            {found.map(i => (
              <button
                key={i.mediaId}
                type="button"
                onClick={() => onPick(i)}
                className="flex cursor-pointer items-center gap-3 rounded-card p-1.5 text-left hover:bg-white/8"
              >
                <Cover src={i.cover} alt={i.title} className="h-13 w-9.5 shrink-0 rounded-[4px]" />
                <span className="min-w-0">
                  <span className="block truncate text-body font-bold">{i.title}</span>
                  {i.year && <span className="block text-meta text-white/55">{i.year}</span>}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
