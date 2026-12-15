/**
 * The pieces of the notifications page.
 *
 * Flat throughout: no glow, no gradients, no tinted fills.
 * Coral is kept for the buttons, the unread dot and the counts, and nothing else.
 */
import { CONTACT } from '@/features/settings/docs';
import { useEffect, useRef, useState } from 'react';
import { Check, Close, Flame, Gear, Star } from '@/components/icons';
import { Cover, CORAL, GHOST, ICON, TOAST, UNDO } from '@/components/controls';
import { Avatar } from '@/features/profile/parts';
import { SWITCHES, when } from './data';
import type { Note, Person, Prefs } from './data';

/** The outline pill the header and the rows share. */
const PILL = GHOST;

/** A coral count. Hidden at zero rather than shown as a nought. */
export function Count({ n }: { n: number }) {
  if (!n) return null;
  return (
    <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-coral px-1 text-[10px] font-extrabold text-ink-inverse [font-variant-numeric:tabular-nums]">
      {n > 99 ? '99+' : n}
    </span>
  );
}

/** The little mark on the corner of an avatar that says which kind of event this is. */
function Badge({ kind }: { kind: Note['kind'] }) {
  const look =
    kind === 'accepted'
      ? { bg: 'var(--color-mint)', ink: '#0B2416', icon: <Check size={11} /> }
      : { bg: 'var(--color-gold)', ink: '#2A1C00', icon: <Star size={10} on /> };
  return (
    <span
      className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-ground"
      style={{ background: look.bg, color: look.ink }}
    >
      {look.icon}
    </span>
  );
}

function Face({ note }: { note: Note }) {
  if (note.kind === 'removed') {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FF9A9A]/12 text-[#FF9A9A]">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
          <path d="M12 7v6M12 17v.5" /><circle cx="12" cy="12" r="9" />
        </svg>
      </span>
    );
  }
  if (!note.who) {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-white/8 text-[#FF9A9A]">
        <Flame size={19} />
      </span>
    );
  }
  return (
    <span className="relative shrink-0">
      <Avatar name={note.who.username} photo={note.who.avatar} colour={note.who.colour} size={44} />
      {note.kind !== 'request' && <Badge kind={note.kind} />}
    </span>
  );
}

export function Row({
  note, onOpen, onDismiss, onRepost
}: {
  note: Note;
  onOpen: () => void;
  onDismiss: () => void;
  /** A removed review's "Edit and repost". */
  onRepost?: () => void;
}) {
  return (
    <div className={`group relative flex items-start gap-3.5 rounded-card p-3.5 ${note.read ? '' : 'bg-white/4'}`}>
      {/* on the first line rather than centred on the row: a two-line note would put it adrift */}
      {!note.read && <span aria-hidden className="absolute left-0 top-6.5 h-1.75 w-1.75 rounded-full bg-coral" />}
      <Face note={note} />

      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
      <button
        type="button"
        onClick={onOpen}
        className={`flex w-full min-w-0 cursor-pointer flex-col items-start gap-1 text-left ${note.read ? 'text-white/70' : 'text-white/88'}`}
      >
        <span className="text-body leading-relaxed">
          <strong className="font-extrabold text-white">{note.lead}</strong>
          {note.rest}
        </span>
        {note.removed?.note && <span className="text-meta italic leading-relaxed text-white/75">“{note.removed.note}”</span>}
        {note.removed && <span className="text-meta leading-relaxed text-white/65">{note.removed.next}</span>}
        <span className="text-meta text-white/55">{when(note.at)}</span>
        {note.pill && <span className={`${GHOST} mt-1 inline-flex h-7.5 items-center text-micro`}>{note.pill}</span>}
      </button>
      {note.removed && note.media && (
        <span className="mt-1 flex gap-4.5 text-meta font-bold">
          {note.removed.canRepost && (
            <button type="button" onClick={onRepost} className="cursor-pointer text-white underline underline-offset-4 hover:decoration-coral">Edit and repost</button>
          )}
          <a href={`mailto:${CONTACT}?subject=${encodeURIComponent(`Review suspended: ${note.media.title}`)}`}
             className="text-white/70 underline underline-offset-4 hover:text-white">Appeal</a>
        </span>
      )}
      </div>

      {note.media && (
        <Cover src={note.media.cover} alt={note.media.title} className="aspect-3/4 w-9 shrink-0 rounded-[4px]" />
      )}

      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/7 text-white/60 opacity-0 transition-opacity hover:text-white focus-visible:opacity-100 group-hover:opacity-100"
      >
        <Close size={13} />
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ friend requests

export function RequestCard({
  note, state, onAccept, onDecline, onUndo, onProfile
}: {
  note: Note;
  /** What has happened to it since the page loaded. */
  state: 'open' | 'accepted' | 'declined';
  onAccept: () => void;
  onDecline: () => void;
  onUndo: () => void;
  onProfile: () => void;
}) {
  const person = note.who as Person;
  const settled = state !== 'open';
  return (
    <div
      className={`flex items-center gap-3.5 rounded-panel border px-4 py-3.5 ${
        state === 'declined' ? 'border-white/8 bg-transparent' : 'border-white/12 bg-panel'
      }`}
    >
      <Avatar name={person.username} photo={person.avatar} colour={person.colour} size={48} />

      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-body text-white/88">
          <button type="button" onClick={onProfile} className="cursor-pointer font-extrabold text-white hover:text-coral">
            {person.username}
          </button>
          {state === 'accepted' ? ' is now your friend.' : state === 'declined' ? ' · request declined.' : ' wants to be friends.'}
        </span>
        <span className="text-meta text-white/55">{settled ? when(note.at) : note.meta}</span>
      </span>

      {state === 'open' && (
        <>
          <button type="button" onClick={onDecline} aria-label={`Decline ${person.username}`} className={PILL}>
            Decline
          </button>
          <button type="button" onClick={onAccept} aria-label={`Accept ${person.username}`} className={CORAL}>
            Accept
          </button>
        </>
      )}
      {state === 'accepted' && (
        <button type="button" onClick={onProfile} className={PILL}>
          View profile
        </button>
      )}
      {state === 'declined' && (
        <button
          type="button"
          onClick={onUndo}
          className={UNDO}
        >
          Undo
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------ settings

export function Settings({ prefs, onChange, onClose }: { prefs: Prefs; onChange: (p: Prefs) => void; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  return (
    <>
      <div className="fixed inset-0 z-40" onPointerDown={onClose} />
      <div
        ref={panel}
        className="absolute right-0 top-11 z-50 w-80 rounded-panel border border-white/14 bg-[#1A1416] p-4"
      >
        <p className="mb-3 text-meta font-extrabold">Notify me about</p>
        <div className="flex flex-col gap-1">
          {SWITCHES.map(([key, label]) => (
            <label key={key} className="flex cursor-pointer items-center justify-between gap-3 rounded-control py-2 text-body text-white/85 hover:text-white">
              {label}
              <input
                type="checkbox"
                checked={prefs[key]}
                onChange={e => onChange({ ...prefs, [key]: e.target.checked })}
                className="peer sr-only"
              />
              <span
                aria-hidden
                className={`relative h-5 w-8.5 shrink-0 rounded-full transition-colors ${prefs[key] ? 'bg-coral' : 'bg-white/18'}`}
              >
                <span
                  className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform motion-reduce:transition-none"
                  style={{ transform: prefs[key] ? 'translateX(14px)' : 'none' }}
                />
              </span>
            </label>
          ))}
        </div>
      </div>
    </>
  );
}

export const SettingsButton = ({ onClick }: { onClick: () => void }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label="Notification settings"
    className={ICON}
  >
    <Gear size={17} />
  </button>
);

// -------------------------------------------------------------------- empty states

export function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="my-auto flex flex-col items-center gap-3 py-12 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/7 text-mint">
        <Check size={22} />
      </span>
      <p className="text-lead font-extrabold">{title}</p>
      <p className="max-w-80 text-meta leading-relaxed text-white/60">{body}</p>
    </div>
  );
}

// --------------------------------------------------------------------------- toast

export function Toast({ text, onUndo, onClose }: { text: string; onUndo?: () => void; onClose: () => void }) {
  return (
    <div
      role="status"
      className={TOAST}
    >
      {text}
      {onUndo && (
        <button type="button" onClick={onUndo} className={UNDO}>
          Undo
        </button>
      )}
      <button type="button" onClick={onClose} aria-label="Dismiss" className="cursor-pointer text-white/50 hover:text-white">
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

export function Tabs({ tab, onTab, counts }: { tab: Tab; onTab: (t: Tab) => void; counts: Record<Tab, number> }) {
  return (
    <div role="tablist" aria-label="Notifications" className="flex gap-2">
      {TABS.map(([key, label]) => (
        <button
          key={key}
          role="tab"
          aria-selected={tab === key}
          onClick={() => onTab(key)}
          className={`flex h-9 cursor-pointer items-center gap-2 rounded-control border px-4 text-meta font-bold transition-colors ${
            tab === key ? 'border-white bg-white text-[#111]' : 'border-white/20 text-white/75 hover:border-coral hover:text-white'
          }`}
        >
          {label}
          {tab !== key && <Count n={counts[key]} />}
        </button>
      ))}
    </div>
  );
}

/** Kept here so the page body stays about behaviour. */
export const EMPTY: Record<Tab, { title: string; body: string }> = {
  all: {
    title: "You're all caught up",
    body: 'Friend requests, friends rating things you have and your streak will show up here.'
  },
  requests: { title: 'No friend requests', body: "When someone wants to be friends, you'll see it here." },
  activity: {
    title: 'Nothing new',
    body: "Friends rating or picking out things on your shelf will show up here, and so will your streak."
  }
};


export function useNow(on: boolean) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => tick(n => n + 1), 60_000);
    return () => clearInterval(t);
  }, [on]);
}
