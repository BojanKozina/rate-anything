/**
 * The pieces of the notifications page.
 *
 * Flat throughout: no glow, no gradients, no tinted fills.
 * Coral is kept for the buttons, the unread dot and the counts, and nothing else.
 */
import { CONTACT } from '@/features/settings/docs';
import { useEffect, useState } from 'react';
import { Close, Flame } from '@/components/icons';
import { Cover, TOAST, UNDO, SMALL } from '@/components/controls';
import { initialOf, swatchOf } from '@/features/profile/data';
import { when } from './data';
import type { Note } from './data';
import { titled } from '@/features/library/menuTag';

const FACE = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[17px] font-bold text-[#151213]';

function Face({ note }: { note: Note }) {
  if (note.kind === 'removed') return <span aria-hidden className={`${FACE} bg-coral-soft`}>!</span>;
  if (!note.who) return <span aria-hidden className={`${FACE} rounded-panel! bg-[#3a2325] text-coral-soft`}><Flame size={24} /></span>;
  const { username, avatar, colour } = note.who;
  return (
    <span aria-hidden className={FACE} style={{ background: avatar ? `url(${avatar}) center/cover no-repeat, var(--color-raised)` : swatchOf(username, colour)[2] }}>
      {!avatar && initialOf(username)}
    </span>
  );
}

/** One notice. A request ends in its two answers, anything else in a way to dismiss it. */
export function Row({ note, onOpen, onDismiss, onAccept, onIgnore, onRepost }: {
  note: Note;
  onOpen: () => void;
  onDismiss: () => void;
  onAccept: () => void;
  onIgnore: () => void;
  /** A removed review's Edit. */
  onRepost: () => void;
}) {
  const asks = note.kind === 'request';
  return (
    <div className="group relative flex flex-wrap items-center gap-2.5 rounded-card p-2.5 hover:bg-ink/5">
      {!note.read && <span role="img" aria-label="New" className="absolute left-px top-8 h-1.5 w-1.5 rounded-full bg-coral" />}
      <button type="button" onClick={onOpen} title={note.media?.title} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 text-left text-[15px] leading-[1.35]">
        <Face note={note} />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          <b>{note.lead}</b>{note.rest}
          {note.removed?.note && <span className="block text-ink/78">“{note.removed.note}”</span>}
          {note.removed && <span className="block text-ink/78">{note.removed.next}</span>}
          <span className="mt-0.5 block text-[13px] text-ink/58">{asks && note.meta ? note.meta : when(note.at)}</span>
        </span>
      </button>
      {note.media && !note.removed && <span {...titled({ ...note.media, mediaId: note.media.id })} className="shrink-0"><Cover src={note.media.cover} alt={note.media.title} className="h-12 w-9 rounded-[4px] ring-1 ring-ink/13" /></span>}
      {asks ? (
        <span className="flex shrink-0 gap-1.5">
          <button type="button" aria-label={`Accept ${note.who?.username}`} onClick={onAccept} className={`${SMALL} border-coral bg-coral text-ink-inverse hover:border-coral-hover hover:bg-coral-hover`}>Accept</button>
          <button type="button" aria-label={`Ignore ${note.who?.username}`} onClick={onIgnore} className={SMALL}>Ignore</button>
        </span>
      ) : (
        <button type="button" onClick={onDismiss} aria-label="Dismiss notification"
                className="flex h-7.5 w-7.5 shrink-0 cursor-pointer items-center justify-center rounded-control text-ink/60 opacity-0 hover:bg-ink/12 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100">
          <Close size={13} />
        </button>
      )}
      {note.removed && note.media && (
        <span className="flex basis-full gap-1.5 pl-14.5">
          {note.removed.canRepost && <button type="button" onClick={onRepost} className={SMALL}>Edit</button>}
          <a href={`mailto:${CONTACT}?subject=${encodeURIComponent(`Review suspended: ${note.media.title}`)}`} className={`${SMALL} inline-flex items-center`}>Appeal</a>
        </span>
      )}
    </div>
  );
}

// -------------------------------------------------------------------- empty states

export function Empty({ mark = '✓', title, body, children }: { mark?: string; title: string; body: string; children?: React.ReactNode }) {
  return (
    <div className="m-auto flex max-w-82.5 flex-col items-center gap-2 text-center text-[15px] leading-normal text-ink/70">
      <span aria-hidden className="mb-2 flex h-15 w-15 items-center justify-center rounded-full bg-[#231d1e] text-[22px] font-bold text-[#bff0d2]">{mark}</span>
      <b className="text-[20px] text-ink">{title}</b>
      {body}
      {children}
    </div>
  );
}

// --------------------------------------------------------------------------- toast

export function Toast({ text, action = 'Undo', onUndo, onClose, onHold }: {
  text: string;
  action?: string;
  onUndo?: () => void;
  onClose: () => void;
  /** The pointer or the keyboard is on it: whoever runs the clock should stop it. */
  onHold?: (on: boolean) => void;
}) {
  return (
    <div
      role="status"
      data-toast
      className={TOAST}
      onMouseEnter={() => onHold?.(true)}
      onMouseLeave={() => onHold?.(false)}
      onFocus={() => onHold?.(true)}
      onBlur={() => onHold?.(false)}
    >
      {text}
      {onUndo && (
        <button type="button" onClick={onUndo} className={UNDO}>
          {action}
        </button>
      )}
      <button type="button" onClick={onClose} aria-label="Dismiss" className="cursor-pointer text-ground/50 hover:text-ground">
        <Close size={13} />
      </button>
    </div>
  );
}

export const TABS = [
  ['all', 'All'],
  ['requests', 'Friend requests'],
  ['activity', 'Activity']
] as const;

export type Tab = (typeof TABS)[number][0];

export function useNow(on: boolean) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => tick(n => n + 1), 60_000);
    return () => clearInterval(t);
  }, [on]);
}
