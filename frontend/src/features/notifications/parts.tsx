/**
 * The pieces of the notifications page.
 *
 * Flat throughout: no glow, no gradients, no tinted fills.
 * Coral is kept for the buttons, the unread dot and the counts, and nothing else.
 */
import { CONTACT } from '@/features/settings/docs';
import { useEffect, useRef, useState } from 'react';
import { Check, Close, Flame, Gear, Star } from '@/components/icons';
import { Cover, ICON, TOAST, UNDO } from '@/components/controls';
import { Avatar } from '@/features/profile/parts';
import { SWITCHES, when } from './data';
import type { Note, Person, Prefs } from './data';

/** A coral count. Hidden at zero rather than shown as a nought. */
export function Count({ n }: { n: number }) {
  if (!n) return null;
  return (
    <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-coral px-1 text-micro font-extrabold text-ink-inverse [font-variant-numeric:tabular-nums]">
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
  const ratedMatch =
    note.kind === 'rated'
      ? /^ rated (.+?) ★ ([0-9.]+)\.(.*)$/.exec(note.rest)
      : null;
  const pickedMatch =
    note.kind === 'picked'
      ? /^ added (.+?) to their Top 4\.(.*)$/.exec(note.rest)
      : null;
  const yours = (ratedMatch?.[3] ?? pickedMatch?.[2] ?? '').trim();

  const messageBody = ratedMatch ? (
    <span className="flex w-full min-w-0 items-baseline gap-1 text-meta leading-snug">
      <strong className="shrink-0 font-extrabold text-white">{note.lead}</strong>
      <span className="min-w-0 truncate" title={ratedMatch[1]}>
        rated <span className="font-bold text-white">{ratedMatch[1]}</span>
      </span>
      <span className="shrink-0 whitespace-nowrap font-bold text-amber">★ {ratedMatch[2]}</span>
    </span>
  ) : pickedMatch ? (
    <span className="flex w-full min-w-0 items-baseline gap-1 text-meta leading-snug">
      <strong className="shrink-0 font-extrabold text-white">{note.lead}</strong>
      <span className="min-w-0 truncate" title={pickedMatch[1]}>
        added <span className="font-bold text-white">{pickedMatch[1]}</span> to Top 4
      </span>
    </span>
  ) : (
    <span className="text-meta leading-snug">
      <strong className="font-extrabold text-white">{note.lead}</strong>
      {note.rest}
    </span>
  );

  const removedActions = note.removed && note.media && (
    <span className="mt-1 flex gap-4 text-micro font-bold">
      {note.removed.canRepost && (
        <button type="button" onClick={onRepost} className="cursor-pointer text-white underline underline-offset-4 hover:decoration-coral">Edit and repost</button>
      )}
      <a href={`mailto:${CONTACT}?subject=${encodeURIComponent(`Review suspended: ${note.media.title}`)}`}
         className="text-white/70 underline underline-offset-4 hover:text-white">Appeal</a>
    </span>
  );

  return (
    <div className={`group relative flex items-center gap-[11.5px] rounded-card border px-[11.5px] py-[10.5px] transition-colors hover:bg-white/[0.05] ${note.read ? 'border-white/6 bg-white/[0.02]' : 'border-white/10 bg-white/[0.045]'}`}>
      <Face note={note} />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <button
          type="button"
          onClick={onOpen}
          title={note.media?.title}
          className={`flex w-full min-w-0 cursor-pointer flex-col items-start gap-0.5 text-left ${note.read ? 'text-white/70' : 'text-white/90'}`}
        >
          {messageBody}
          {yours && <span className="text-micro font-medium text-mint/85">{yours}</span>}
          {note.removed?.note && <span className="text-micro italic leading-snug text-white/75">“{note.removed.note}”</span>}
          {note.removed && <span className="text-micro leading-snug text-white/65">{note.removed.next}</span>}
          <span className="mt-0.5 flex items-center gap-2 text-micro text-white/45">
            {!note.read && <span className="font-bold text-coral">New</span>}
            <span>{when(note.at)}</span>
          </span>
        </button>
        {removedActions}
      </div>
      {note.pill && (
        <button
          type="button"
          onClick={onOpen}
          className="shrink-0 cursor-pointer whitespace-nowrap rounded-control border border-white/18 px-[10.5px] py-[4.75px] text-micro font-semibold text-white/85 transition-colors hover:border-white/35 hover:bg-white/[0.06] hover:text-white"
        >
          {note.pill}
        </button>
      )}
      {note.media && (
        <button type="button" onClick={onOpen} className="shrink-0 cursor-pointer">
          <Cover src={note.media.cover} alt={note.media.title} className="aspect-3/4 w-9 shrink-0 rounded-[4px]" />
        </button>
      )}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/45 opacity-0 transition-opacity hover:bg-white/8 hover:text-white focus-visible:opacity-100 group-hover:opacity-100"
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
      className={`flex items-center gap-2.5 rounded-card border p-3 transition-colors hover:bg-white/[0.05] ${
        state === 'declined' ? 'border-white/6 bg-white/[0.02]' : 'border-white/10 bg-white/[0.045]'
      }`}
    >
      <Avatar name={person.username} photo={person.avatar} colour={person.colour} size={38} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-meta leading-snug text-white/90">
          <button type="button" onClick={onProfile} className="cursor-pointer font-extrabold text-white hover:text-coral">
            {person.username}
          </button>
          {state === 'accepted' ? ' is now your friend.' : state === 'declined' ? ' · request declined.' : ' wants to be friends.'}
        </span>
        <span className="flex items-center gap-2 text-micro text-white/45">
          {state === 'open' && <span className="font-bold text-coral">New</span>}
          <span>{settled ? when(note.at) : note.meta}</span>
        </span>
      </div>
      {state === 'open' && (
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onDecline}
            aria-label={`Decline ${person.username}`}
            className="h-7.5 cursor-pointer rounded-control border border-white/18 px-2.5 text-micro font-bold text-white/80 transition-colors hover:border-coral hover:text-white"
          >
            Decline
          </button>
          <button
            type="button"
            onClick={onAccept}
            aria-label={`Accept ${person.username}`}
            className="h-7.5 cursor-pointer rounded-control bg-coral px-3 text-micro font-bold text-ink-inverse transition-colors hover:bg-coral-hover"
          >
            Accept
          </button>
        </div>
      )}
      {state === 'accepted' && (
        <button
          type="button"
          onClick={onProfile}
          className="h-7.5 shrink-0 cursor-pointer rounded-control border border-white/18 px-2.5 text-micro font-bold text-white/85 transition-colors hover:border-coral hover:text-white"
        >
          View profile
        </button>
      )}
      {state === 'declined' && (
        <button type="button" onClick={onUndo} className={UNDO}>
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
