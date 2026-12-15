/**
 * The faces of mute, block and report: the ⋯ menu, the two dialogs, and the
 * Blocked & muted list in the profile editor. They all share the rules in safety.ts.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import { useDialog, useMenu } from '@/components/overlay';
import { errText } from '@/features/library/api';
import { Avatar } from './parts';
import { NOTE_MAX, REASONS, block, fetchHidden, mute, report, reportProblem, unblock, unmute } from './safety';
import type { Hidden, Reason } from './safety';

export type Who = { id: string; username: string; colour: string | null; photo: string | null };

const BTN = 'inline-flex h-10 cursor-pointer items-center justify-center rounded-[10px] px-4.5 text-[14px] font-bold focus-visible:outline-white';
const GHOST = `${BTN} border border-white/18 hover:border-white/32 hover:bg-white/6`;
const CORAL = `${BTN} bg-coral text-ink-inverse hover:bg-coral-hover`;
const ITEM = 'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-control px-2.5 text-left text-meta font-bold hover:bg-white/8 focus-visible:bg-white/8';

// ---------------------------------------------------------------------- icons

const I = ({ d, size = 16 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);
export const MUTE_ICON = 'M11 5L6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6';
export const FLAG_ICON = 'M5 21V4M5 4h11l-2 4 2 4H5';
export const NO_ENTRY_ICON = 'M12 3a9 9 0 100 18 9 9 0 000-18zM5.6 5.6l12.8 12.8';
export const NoEntry = ({ size = 16 }: { size?: number }) => <I d={NO_ENTRY_ICON} size={size} />;

// ---------------------------------------------------------------------- ⋯ menu

export type Action = { label: string; icon: string; onPick: () => void; danger?: boolean };
export const PEN_ICON = 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4';
export const BIN_ICON = 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3';

/** A ⋯ button and its menu. `small` is the 30px one for rows and cards. */
export function ActionMenu({ label, items, small }: { label: string; items: Action[]; small?: boolean }) {
  const [open, setOpen] = useState(false);
  const m = useMenu(open, () => setOpen(false));
  const size = small ? 'h-7.5 w-7.5 rounded-lg text-white/60 hover:bg-white/7' : 'h-9.5 w-9.5 rounded-[10px] border border-white/20 text-white/75 hover:bg-white/8';
  return (
    // relative: the menu opens inside this box, so a tile's overflow keeps it in the tile
    <span className="no-drag relative shrink-0">
      <button
        ref={m.trigger}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={e => {
          e.stopPropagation();
          setOpen(o => !o);
        }}
        className={`flex cursor-pointer items-center justify-center hover:text-white ${size}`}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {open && (
        <div
          ref={m.menu}
          role="menu"
          onKeyDown={m.onKeyDown}
          onClick={e => e.stopPropagation()}
          className="absolute right-0 top-full z-30 mt-1.5 flex min-w-52.5 flex-col rounded-[10px] border border-white/14 bg-raised p-1.5 shadow-panel motion-safe:animate-[pop_.14s_ease-out]"
        >
          {items.map(it => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                it.onPick();
              }}
              className={`${ITEM} ${it.danger ? 'text-[#FF9A9A]' : ''}`}
            >
              <I d={it.icon} /> {it.label}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/** Mute, Report and Block for someone else. On a review, Report comes first and
 *  reports the review rather than the person. */
export function MoreMenu({ who, muted, review, small, onMute, onReport, onBlock }: {
  who: Who;
  muted: boolean;
  review?: boolean;
  small?: boolean;
  onMute: () => void;
  onReport: () => void;
  onBlock: () => void;
}) {
  const muteItem = { label: `${muted ? 'Unmute' : 'Mute'} ${who.username}`, icon: MUTE_ICON, onPick: onMute };
  const reportItem = { label: review ? 'Report review' : `Report ${who.username}`, icon: FLAG_ICON, onPick: onReport };
  const blockItem = { label: `Block ${who.username}`, icon: NO_ENTRY_ICON, onPick: onBlock, danger: true };
  return (
    <ActionMenu
      small={small}
      label={review ? `More for ${who.username}’s review` : `More for ${who.username}`}
      items={review ? [reportItem, muteItem, blockItem] : [muteItem, reportItem, blockItem]}
    />
  );
}

// ---------------------------------------------------------------------- dialogs

function Modal({ label, alert, width, onClose, children }: { label: string; alert?: boolean; width: number; onClose: () => void; children: ReactNode }) {
  const panel = useDialog(true, onClose);
  // portalled: a widget tile's backdrop blur would otherwise trap a fixed overlay inside it
  return createPortal(
    <div className="fixed inset-0 z-60 flex items-center justify-center p-6">
      <div aria-hidden className="absolute inset-0 bg-[rgba(5,4,4,.7)] motion-safe:animate-[pop_.15s_ease-out]" onClick={onClose} />
      <div
        ref={panel}
        role={alert ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-label={label}
        className="relative flex max-h-full flex-col gap-4 overflow-y-auto rounded-2xl border border-white/12 bg-[#161214] p-6 text-white shadow-panel"
        style={{ width }}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}

/** Confirm, then block. `onDone` gets the result so the caller can offer Undo. */
export function BlockDialog({ who, friends, onClose, onDone }: { who: Who; friends: boolean; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true);
    setErr('');
    try {
      await block(who.id);
      onDone();
    } catch (e) {
      setErr(errText(e, 'Could not block them.'));
      setBusy(false);
    }
  };
  const lines = [
    friends ? 'You’ll stop being friends.' : 'Any friend request between you is cancelled.',
    'They can’t see your profile or find you in search.',
    'Their ratings and reviews disappear for you.',
    'They aren’t told.'
  ];
  return (
    <Modal label={`Block ${who.username}?`} alert width={440} onClose={onClose}>
      <div className="flex items-center gap-3">
        <Avatar name={who.username} photo={who.photo} colour={who.colour} size={44} />
        <h2 className="m-0 text-[20px] font-extrabold">Block {who.username}?</h2>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[14px] text-white/75">
        {lines.map(l => (
          <li key={l} className="flex items-start gap-2.5"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 bg-white/50" />{l}</li>
        ))}
      </ul>
      {err && <p className="m-0 text-meta text-coral-soft">{err}</p>}
      {/* Cancel first in the DOM, so it takes focus on open */}
      <div className="flex justify-end gap-2.5">
        <button type="button" onClick={onClose} className={GHOST}>Cancel</button>
        <button type="button" onClick={() => void go()} disabled={busy} className={CORAL}>Block</button>
      </div>
    </Modal>
  );
}

export function ReportDialog({ who, review, blocked, onClose, onBlocked }: {
  who: Who;
  /** The review being reported, if it is one. */
  review?: number | null;
  blocked: boolean;
  onClose: () => void;
  /** Called when "Also block" took effect, so the page can show the person as blocked. */
  onBlocked: () => void;
}) {
  const on = review ? 'review' : 'person';
  const [reason, setReason] = useState<Reason | null>(null);
  const [note, setNote] = useState('');
  const [also, setAlso] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState<{ blocked: boolean } | null>(null);
  const why = reportProblem(on, reason, note);

  const send = async () => {
    if (why || busy) return setErr(why);
    setBusy(true);
    setErr('');
    try {
      await report({ target: who.id, review, reason: reason!, note });
      if (also && !blocked) {
        await block(who.id);
        onBlocked();
      }
      setSent({ blocked: blocked || also });
    } catch (e) {
      setErr(errText(e, 'Could not send that report.'));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Modal label="Report sent" width={460} onClose={onClose}>
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#16231C] text-mint">
          <I d="M5 12l5 5 9-10" size={22} />
        </span>
        <h2 className="m-0 text-[20px] font-extrabold">Thanks for telling us</h2>
        <p className="m-0 text-[14px] text-white/70">
          {sent.blocked ? `You’ve blocked ${who.username}. ` : ''}We’ll take a look. {who.username} won’t know who reported them.
        </p>
        <button type="button" onClick={onClose} className={`${CORAL} w-full`}>Done</button>
      </Modal>
    );
  }

  const title = review ? `Report ${who.username}’s review` : `Report ${who.username}`;
  return (
    <Modal label={title} width={460} onClose={onClose}>
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-[20px] font-extrabold">{title}</h2>
        <p className="m-0 text-[14px] text-white/65">What’s wrong with it?</p>
      </div>
      <div role="radiogroup" aria-label="Reason" className="flex flex-col gap-2">
        {REASONS[on].map(([value, label]) => {
          const picked = reason === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={picked}
              onClick={() => setReason(value)}
              className={`flex h-11 cursor-pointer items-center gap-3 rounded-[10px] border px-3.5 text-left text-[14px] font-bold ${
                picked ? 'border-white/45 bg-white/6' : 'border-white/14 hover:border-white/28'
              }`}
            >
              <span aria-hidden className="flex h-4.5 w-4.5 items-center justify-center rounded-full border-2" style={{ borderColor: picked ? 'var(--color-coral)' : 'rgba(255,255,255,.4)' }}>
                {picked && <span className="h-2 w-2 rounded-full bg-coral" />}
              </span>
              {label}
            </button>
          );
        })}
      </div>
      {reason === 'other' && (
        <label className="flex flex-col gap-1.5">
          <span className="text-meta font-bold text-white/70">Tell us a bit more</span>
          <textarea
            value={note}
            onChange={e => setNote(e.target.value)}
            maxLength={NOTE_MAX}
            rows={3}
            aria-required="true"
            className="resize-y rounded-[10px] border border-white/16 bg-white/4 px-3 py-2.5 text-[14px] text-white"
          />
          <span className="self-end text-micro text-white/50 tabular-nums">{note.length} / {NOTE_MAX}</span>
        </label>
      )}
      <label className={`flex items-center gap-2.5 text-[14px] ${blocked ? 'text-white/55' : 'cursor-pointer'}`}>
        <input
          type="checkbox"
          checked={blocked || also}
          disabled={blocked}
          onChange={e => setAlso(e.target.checked)}
          className="h-4.5 w-4.5 accent-coral"
        />
        {blocked ? `You’ve already blocked ${who.username}` : `Also block ${who.username}`}
      </label>
      {err && <p className="m-0 text-meta text-coral-soft">{err}</p>}
      <div className="flex justify-end gap-2.5">
        <button type="button" onClick={onClose} className={GHOST}>Cancel</button>
        <button
          type="button"
          aria-disabled={!!why || busy}
          onClick={() => void send()}
          className={`${CORAL} ${why || busy ? 'cursor-default opacity-45 hover:bg-coral' : ''}`}
        >
          Send report
        </button>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------- Blocked & muted

const day = (iso: string) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });

/** Settings → Privacy. `say` shows the page's toast, with Undo. */
export function HiddenList({ say }: { say: (text: string, undo: () => void) => void }) {
  const [list, setList] = useState<Hidden[] | null>(null);
  const [tab, setTab] = useState<'mute' | 'block'>('mute');
  const [err, setErr] = useState('');
  const load = () => fetchHidden().then(setList).catch(e => setErr(errText(e, 'Could not load this list.')));
  useEffect(() => {
    void load();
  }, []);

  const lift = async (h: Hidden) => {
    setList(l => l?.filter(x => !(x.id === h.id && x.kind === h.kind)) ?? l);
    try {
      if (h.kind === 'mute') await unmute(h.id);
      else await unblock(h.id);
      say(h.kind === 'mute' ? `${h.username} unmuted` : `${h.username} unblocked. You’re not friends anymore.`, async () => {
        // the same person, put back the way they were
        if (h.kind === 'mute') await mute(h.id);
        else await block(h.id);
        void load();
      });
    } catch (e) {
      setErr(errText(e, 'That did not work.'));
      void load();
    }
  };

  const shown = (list ?? []).filter(h => h.kind === tab);
  const count = (k: Hidden['kind']) => (list ?? []).filter(h => h.kind === k).length;
  return (
    <section aria-label="Blocked and muted" className="flex flex-col gap-3">
      <div role="tablist" aria-label="Blocked and muted" className="flex w-fit gap-0.5 rounded-lg border border-white/12 bg-white/6 p-0.75">
        {(['mute', 'block'] as const).map(k => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`h-6.5 cursor-pointer rounded-[5px] px-2.5 text-[12px] font-bold ${tab === k ? 'bg-white text-ground' : 'text-white/75'}`}
          >
            {k === 'mute' ? 'Muted' : 'Blocked'} · {count(k)}
          </button>
        ))}
      </div>
      <p className="m-0 text-meta text-white/60">
        {tab === 'mute'
          ? 'You stay friends. Their ratings, reviews and likes don’t show in your feed or notifications. They aren’t told.'
          : 'They can’t see your profile, find you in search or send you requests. They aren’t told.'}
      </p>
      {err && <p className="m-0 text-meta text-coral-soft">{err}</p>}
      {list && !shown.length && (
        <p className="m-0 text-meta text-white/50">{tab === 'mute' ? 'You haven’t muted anyone.' : 'You haven’t blocked anyone.'}</p>
      )}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {shown.map(h => (
          <li key={h.kind + h.id} className="flex items-center gap-3">
            <Avatar name={h.username} photo={h.photo} colour={h.colour} size={36} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[14px] font-bold">{h.username}</span>
              <span className="text-[12px] text-white/50">{h.kind === 'mute' ? 'Muted' : 'Blocked'} {day(h.since)}</span>
            </span>
            <button type="button" onClick={() => void lift(h)} className="h-8 cursor-pointer rounded-[7px] border border-white/18 px-3 text-[13px] font-bold hover:border-white/32 hover:bg-white/6">
              {h.kind === 'mute' ? 'Unmute' : 'Unblock'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
