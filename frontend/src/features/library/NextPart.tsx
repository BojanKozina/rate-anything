import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Cover } from '@/components/controls';
import { useSay } from '@/features/left/parts';
import {
  STATUS, cachedLibrary, errText, libraryOwner, removeFromLibrary, restoreShelf, saveCatalogItem, setShelfState, shelveMedia, statusLabel, takeOffShelf
} from './api';
import type { Finish } from './api';
import type { LooseEnd } from './loose';
import { titled } from './menuTag';
import { partSaved } from './useLooseEnds';

const B = 'no-drag inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap border font-bold transition-[background-color,border-color,color,scale] active:scale-97 disabled:cursor-wait disabled:opacity-60';
const SIZE = { s: 'h-8 rounded-control px-[13px] text-meta', m: 'h-10 rounded-control px-4.5 text-[14px]' };
export const QUIET_LINK = 'no-drag cursor-pointer text-[14px] font-bold text-ink/62 transition-colors hover:text-ink';

/** Opening and shelving the next part, for every place that offers one. `toast` has to be drawn. */
export function useNext(state?: object) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState<number | null>(null);
  const { say: setNote, toast } = useSay();

  const run = async (z: LooseEnd, fallback: string, work: () => Promise<void>) => {
    if (busy !== null) return;
    setBusy(z.id);
    setNote(null);
    try {
      await work();
    } catch (e) {
      setNote({ text: errText(e, fallback) });
    } finally {
      setBusy(null);
    }
  };
  /** The part's own page id; a part nobody saved yet is saved first. */
  const idOf = async (z: LooseEnd, p = z.next) => {
    if (p.mediaId) return p.mediaId;
    const id = await saveCatalogItem(z.type, p.externalId);
    partSaved(z.type, p.externalId, id);
    return id;
  };

  /** What takes this title back to how it is right now. */
  const backTo = (uid: string, id: number, status: LooseEnd['next']['status']) => {
    const was = cachedLibrary().find(i => i.mediaId === id);
    return () => (was ? restoreShelf(uid, was) : status ? setShelfState(uid, id, { status }) : removeFromLibrary(uid, id));
  };

  const open = (z: LooseEnd, p = z.next) =>
    run(z, `Could not open ${p.title}.`, async () => void navigate(`/${z.type}s/${await idOf(z, p)}`, { state }));

  const want = (z: LooseEnd) => {
    const { status, title } = z.next;
    // started or shelved is their own choice: it is changed on its page, not by one press here
    if (status === STATUS.inProgress || status === STATUS.shelved) return open(z);
    return run(z, 'Could not save that. Try again.', async () => {
      const uid = libraryOwner();
      const id = await idOf(z);
      const undo = (work: () => Promise<void>) => () => {
        setNote(null);
        void work().catch(e => setNote({ text: errText(e, 'Could not undo that.') }));
      };
      if (status === STATUS.notStarted) {
        const restore = await takeOffShelf(uid, id);
        setNote({ text: `${title} is off your list`, undo: undo(restore) });
      } else {
        const back = backTo(uid, id, status);
        await shelveMedia(uid, id);
        setNote({ text: `${title} is on your list`, undo: undo(back) });
      }
    });
  };

  /** "Already read it": the finish date is known, the next part follows by itself. */
  const finish = (z: LooseEnd, finished: Finish, stars?: number | null) => {
    const { status, title } = z.next;
    return run(z, 'Could not save that. Try again.', async () => {
      const uid = libraryOwner();
      const id = await idOf(z);
      const back = backTo(uid, id, status);
      await setShelfState(uid, id, { status: STATUS.finished, finished, ...(stars && { rating: stars }) });
      setNote({
        text: `${title} marked as ${statusLabel(STATUS.finished, z.type).toLowerCase()}`,
        undo: () => {
          setNote(null);
          void back().catch(e => setNote({ text: errText(e, 'Could not undo that.') }));
        }
      });
    });
  };

  return {
    open, want, finish, idOf, run, busy, say: setNote,
    toast
  };
}
type Next = ReturnType<typeof useNext>;

/** What the "Want to…" button says for the next part, and whether it is already on. */
export function wantState({ next: { status }, type }: LooseEnd) {
  const on = status === STATUS.inProgress || status === STATUS.notStarted || status === STATUS.shelved;
  return {
    on,
    label: status === STATUS.shelved ? 'Shelved for now' : status === STATUS.inProgress ? `${statusLabel(status, type)} now` : on ? 'On your list' : statusLabel(STATUS.notStarted, type)
  };
}

export function WantButton({ z, next, size = 's', className = '' }: { z: LooseEnd; next: Next; size?: 's' | 'm'; className?: string }) {
  const { title } = z.next;
  const { on, label } = wantState(z);
  return (
    <button
      type="button"
      aria-label={`${label}: ${title}`}
      disabled={next.busy === z.id}
      onClick={() => void next.want(z)}
      className={`${B} ${SIZE[size]} ${z.next.status === STATUS.shelved ? 'border-ink/20 text-ink/72 hover:border-ink/50' : on ? 'border-mint/60 text-mint' : 'border-ink/20 hover:border-ink/50'} ${className}`}
    >
      {label}
    </button>
  );
}

/** One series as its next part: the widget's and the library pages' version. */
export function NextCard({ z, next, big }: { z: LooseEnd; next: Next; big?: boolean }) {
  return (
    <div {...titled({ ...z.next, type: z.type })} className={`flex min-h-0 min-w-0 items-center ${big ? 'gap-4.5' : 'gap-3.5'}`}>
      <button type="button" aria-label={`Open ${z.next.title}`} onClick={() => void next.open(z)}
        className="no-drag shrink-0 cursor-pointer rounded-md transition-opacity hover:opacity-85">
        <Cover src={z.next.cover} alt={z.next.title}
          className={`rounded-md ring-1 ring-ink/13 ${big ? 'h-35 w-26.25' : 'h-27 w-20.25'}`} />
      </button>
      <span className="flex min-w-0 flex-1 flex-col items-start gap-[3px]">
        <small className="max-w-full truncate text-meta font-semibold text-ink/64" title={z.name}>{z.name}</small>
        <b className={`line-clamp-2 leading-[1.15] tracking-[-0.01em] ${big ? 'text-[20px]' : 'text-[17px]'}`} title={z.next.title}>{z.next.title}</b>
        <WantButton z={z} next={next} className="mt-[7px]" />
      </span>
    </div>
  );
}
