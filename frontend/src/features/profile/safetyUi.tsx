/**
 * The faces of mute, block and report: the ⋯ menu, the two dialogs, and the
 * Blocked & muted list in the profile editor. They all share the rules in safety.ts.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import { useDialog, useMenu } from '@/components/overlay';
import { errText } from '@/features/library/api';
import { CORAL, EDGE } from '@/features/media/parts';
import { MENU_ROW } from '@/features/library/StatusOptions';
import { Avatar } from './parts';
import { NOTE_MAX, REASONS, block, fetchHidden, mute, report, reportProblem, unblock, unmute } from './safety';
import type { Hidden, Reason } from './safety';

export type Who = { id: string; username: string; colour: string | null; photo: string | null };

/** The surface every popup in the app stands on. */
export const PANEL =
  'relative flex max-h-full max-w-full flex-col gap-5 overflow-y-auto rounded-panel border border-ink/12 bg-raised px-7 pb-6 pt-6.5 text-ink scrollbar-thin motion-safe:animate-[finishIn_.32s_cubic-bezier(.22,.9,.24,1)]';
export const TITLE = 'text-[26px] font-bold leading-[1.15] tracking-[-0.02em] [overflow-wrap:anywhere]';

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
  const size = small ? 'h-7.5 w-7.5 rounded-control text-white/60 hover:bg-white/7' : 'h-9.5 w-9.5 rounded-card border border-white/20 text-white/75 hover:bg-white/8';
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
          className="absolute right-0 top-full z-30 mt-1.5 flex min-w-52.5 flex-col rounded-card bg-overlay p-[5px] shadow-panel motion-safe:animate-[pop_.14s_ease-out]"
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
              className={`${MENU_ROW} ${it.danger ? 'text-[#FF9A9A]' : ''}`}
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

export function Modal({ label, alert, width, onClose, children }: { label: string; alert?: boolean; width: number; onClose: () => void; children: ReactNode }) {
  const panel = useDialog(true, onClose);
  // portalled: a widget tile's backdrop blur would otherwise trap a fixed overlay inside it
  return createPortal(
    <div className="fixed inset-x-0 bottom-0 top-7 z-60 flex items-center justify-center p-4">
      <div aria-hidden className="absolute inset-0 bg-[rgba(9,7,8,.78)] motion-safe:animate-[pop_.15s_ease-out]" onClick={onClose} />
      <div
        ref={panel}
        role={alert ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-label={label}
        className={PANEL}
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
        <h2 className={TITLE}>Block {who.username}?</h2>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[16px] text-ink/78">
        {lines.map(l => (
          <li key={l} className="flex items-start gap-2.5"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-ink/50" />{l}</li>
        ))}
      </ul>
      {err && <p role="alert" className="m-0 text-meta text-coral-soft">{err}</p>}
      {/* Cancel first in the DOM, so it takes focus on open */}
      <div className="flex justify-end gap-2.5">
        <button type="button" onClick={onClose} className={EDGE}>Cancel</button>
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
      <Modal label="Report sent" width={520} onClose={onClose}>
        <span className="flex h-12 w-12 items-center justify-center rounded-panel bg-[#16231C] text-mint">
          <I d="M5 12l5 5 9-10" size={22} />
        </span>
        <h2 className={TITLE}>Thanks for telling us</h2>
        <p className="text-[16px] leading-normal text-ink/78">
          {sent.blocked ? `You’ve blocked ${who.username}. ` : ''}We’ll take a look. {who.username} won’t know who reported them.
        </p>
        <button type="button" onClick={onClose} className={`${CORAL} w-full`}>Done</button>
      </Modal>
    );
  }

  const title = review ? `Report ${who.username}’s review` : `Report ${who.username}`;
  return (
    <Modal label={title} width={520} onClose={onClose}>
      <h2 className={TITLE}>{title}</h2>
      <div role="radiogroup" aria-label="Reason" className="-my-1">
        {REASONS[on].map(([value, label]) => <Choice key={value} on={reason === value} label={label} onPick={() => setReason(value)} />)}
      </div>
      <label className="block text-[14px] font-bold text-ink/72">
        <span className="flex justify-between">
          {reason === 'other' ? 'Tell us a bit more' : 'Anything we should know? (optional)'}
          {note.length > NOTE_MAX - 100 && <span className="font-semibold tabular-nums text-ink/58">{NOTE_MAX - note.length} left</span>}
        </span>
        <textarea
          value={note}
          onChange={e => setNote(e.target.value)}
          maxLength={NOTE_MAX}
          rows={3}
          aria-required={reason === 'other'}
          className="mt-2 block w-full resize-none rounded-control border border-ink/20 bg-sunk px-[13px] py-2.5 text-[15px] font-normal leading-[1.45] text-ink outline-none! focus:border-coral"
        />
      </label>
      <label className={`flex items-center gap-2.5 text-[15px] font-bold ${blocked ? 'text-ink/55' : 'cursor-pointer'}`}>
        <input type="checkbox" className="ckb" checked={blocked || also} disabled={blocked} onChange={e => setAlso(e.target.checked)} />
        {blocked ? `You’ve already blocked ${who.username}` : `Also block ${who.username}`}
      </label>
      {err && <p role="alert" className="m-0 text-meta text-coral-soft">{err}</p>}
      <div className="flex justify-end gap-2.5">
        <button type="button" onClick={onClose} className={EDGE}>Cancel</button>
        <button
          type="button"
          aria-disabled={!!why || busy}
          onClick={() => void send()}
          className={`${CORAL} ${why || busy ? 'cursor-default opacity-45' : ''}`}
        >
          Send report
        </button>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------------ radio

/** A radio with a title and a line under it, as every list of choices in the app shows them. */
export function Choice({ on, label, help, onPick }: { on: boolean; label: string; help?: string; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick} className="flex w-full cursor-pointer gap-3 border-b border-ink/9 py-2.5 text-left text-ink">
      <i aria-hidden className={`mt-px h-4.5 w-4.5 shrink-0 rounded-full ${on ? 'border-5 border-coral' : 'border-2 border-ink/42'}`} />
      <span>
        <b className="block text-[15px]">{label}</b>
        {help && <span className="mt-0.5 block text-[13px] font-semibold leading-[1.35] text-ink/58">{help}</span>}
      </span>
    </button>
  );
}

// ------------------------------------------------------------- Blocked & muted

const day = (iso: string) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });

/** Settings → Privacy. `say` shows the page's toast, with Undo. */
/** Settings' boxes of rows. */
export const GROUP = 'mb-4 rounded-panel border border-ink/10 bg-[#141112]';
export const GROUP_ROW = 'flex min-h-19.5 w-full items-center gap-5 border-b border-ink/8 px-5 py-3.5 text-left last:border-b-0';
export const ROW_NOTE = 'mt-0.75 block text-[14px] leading-[1.45] text-ink/62';

export function HiddenList({ say }: { say: (text: string, undo: () => void) => void }) {
  const [list, setList] = useState<Hidden[] | null>(null);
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

  return (
    <div className={GROUP}>
      {err && <p role="alert" className="p-5 text-[14px] text-coral-soft">{err}</p>}
      {list?.map(h => (
        <div key={h.kind + h.id} className={GROUP_ROW}>
          <Avatar name={h.username} photo={h.photo} colour={h.colour} size={40} />
          <span className="min-w-0 flex-1">
            <b className="block truncate text-[16px]">{h.username}</b>
            <span className={ROW_NOTE}>{h.kind === 'mute' ? 'Muted' : 'Blocked'} {day(h.since)}</span>
          </span>
          <button type="button" onClick={() => void lift(h)} className={EDGE}>{h.kind === 'mute' ? 'Unmute' : 'Unblock'}</button>
        </div>
      ))}
      {list && !list.length && (
        <div className={GROUP_ROW}>
          <span><b className="block text-[16px]">Nobody</b><span className={ROW_NOTE}>Block or mute someone from your friends list and they show up here.</span></span>
        </div>
      )}
    </div>
  );
}

/** The words of a settings row. */
export const RowText = ({ t, d }: { t: string; d: React.ReactNode }) => (
  <span className="min-w-0 flex-1"><b className="block text-[16px]">{t}</b><span className={ROW_NOTE}>{d}</span></span>
);

export function Switch({ on, label, onFlip, disabled }: { on: boolean; label: string; onFlip: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onFlip} disabled={disabled}
            className={`h-7 w-12 shrink-0 cursor-pointer disabled:cursor-default disabled:opacity-50 rounded-full p-0.75 transition-colors ${on ? 'bg-coral' : 'bg-[#3a3335]'}`}>
      <i className={`block h-5.5 w-5.5 rounded-full bg-ink transition-transform duration-260 ease-out motion-reduce:transition-none ${on ? 'translate-x-5' : ''}`} />
    </button>
  );
}
