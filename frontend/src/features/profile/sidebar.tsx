/**
 * The profile's left column: who this is, and on your own profile the form that
 * edits it. The main column stays on screen while editing, so favourites can be
 * changed in the same draft.
 */
import { useEffect, useRef, useState } from 'react';
import { Camera, Pen, Trash, Upload } from '@/components/icons';
import { useMenu } from '@/components/overlay';
import { BIO_MAX, NAME_MAX, SWATCHES, cleanName, initialOf, swatchOf } from './data';
import type { NameCheck, Swatch } from './data';
import { photoProblem, PHOTO_TYPES } from './api';
import type { Fav, Header, Visibility } from './api';

export type Draft = {
  username: string;
  bio: string;
  visibility: Visibility;
  colour: string | null;
  /** A URL already saved, or a local preview of `file`. */
  photo: string | null;
  /** Picked but not uploaded: that happens on Save. */
  file: File | null;
  favs: Fav[];
};

export const newDraft = (h: Header, favs: Fav[]): Draft => ({
  username: h.username, bio: h.bio, visibility: h.visibility, colour: h.colour, photo: h.photo, file: null, favs
});

const favKey = (favs: Fav[]) => favs.map(f => `${f.slot}:${f.mediaId}`).join('|');
export const sameFavs = (a: Fav[], b: Fav[]) => favKey(a) === favKey(b);

export const BTN = 'inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-[10px] px-4 text-[14px] font-bold focus-visible:outline-2 focus-visible:outline-white';
export const OUTLINE = `${BTN} border border-white/20 hover:border-white/40 hover:bg-white/6`;
export const CORAL_BTN = `${BTN} bg-coral text-ink-inverse hover:bg-coral-hover`;

/** The round avatar the sidebar layout uses. */
export function Round({ name, photo, colour, size }: { name: string; photo: string | null; colour: string | null; size: number }) {
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full font-extrabold text-ink-inverse"
      style={{
        width: size, height: size, fontSize: Math.round(size * 0.4),
        background: photo ? `url(${photo}) center/cover no-repeat, var(--color-raised)` : swatchOf(name, colour)[2]
      }}
    >
      {photo ? '' : initialOf(name)}
    </span>
  );
}

export function SideView({ header, stats, action, after }: { header: Header; stats: [string, string][]; action: React.ReactNode; /** The Friends row, last in the stats list. */ after?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-5">
      <Round name={header.username} photo={header.photo} colour={header.colour} size={104} />
      <div className="flex flex-col gap-2">
        <h1 className="m-0 break-words text-[22px] font-extrabold">{header.username}</h1>
        {header.bio && <p className="m-0 text-[17px] leading-normal text-white/80">{header.bio}</p>}
      </div>
      <div className="relative">{action}</div>
      <dl className="m-0 flex flex-col">
        {stats.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between border-b border-white/7 py-2.5 last:border-b-0">
            <dt className="text-[14px] text-white/60">{label}</dt>
            <dd className="m-0 flex items-baseline">
              <span className="w-16 text-center text-[16px] font-extrabold tabular-nums">{value}</span>
              <span aria-hidden className="w-3" />
            </dd>
          </div>
        ))}
        {after}
      </dl>
    </div>
  );
}

export const EditButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} className={`${OUTLINE} flex-1`}>
    <Pen size={15} /> Edit profile
  </button>
);

export const SettingsButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} aria-label="Settings" title="Settings"
          className="group flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border border-white/18 transition-colors hover:border-white/32 hover:bg-white/6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
    <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
         className="transition-transform duration-400 ease-[cubic-bezier(.34,1.4,.64,1)] group-hover:rotate-45 motion-reduce:transition-none">
      <path d="M18.85 10.54 L21.09 10.56 L21.09 13.44 L18.85 13.46 L17.87 15.81 L19.44 17.41 L17.41 19.44 L15.81 17.87 L13.46 18.85 L13.44 21.09 L10.56 21.09 L10.54 18.85 L8.19 17.87 L6.59 19.44 L4.56 17.41 L6.13 15.81 L5.15 13.46 L2.91 13.44 L2.91 10.56 L5.15 10.54 L6.13 8.19 L4.56 6.59 L6.59 4.56 L8.19 6.13 L10.54 5.15 L10.56 2.91 L13.44 2.91 L13.46 5.15 L15.81 6.13 L17.41 4.56 L19.44 6.59 L17.87 8.19 Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  </button>
);

const VIS: [Visibility, string, string][] = [
  ['public', 'Public', 'Anyone can see your profile.'],
  ['friends', 'Friends only', 'Only friends see your diary, reviews and shelves.'],
  ['private', 'Private', 'Only you. Others see your name and avatar.']
];

const FIELD = 'w-full rounded-[10px] border bg-white/4 text-white outline-none focus:bg-white/6';

export function SideEditor({ who, draft, set, check, busy, error, onCancel, onSave }: {
  who: Header;
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  check: NameCheck;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onSave: () => void;
}) {
  const [avOpen, setAvOpen] = useState(false);
  const [fileErr, setFileErr] = useState('');
  const menu = useMenu(avOpen, () => setAvOpen(false));
  const input = useRef<HTMLInputElement>(null);
  const sw = swatchOf(draft.username || who.username, draft.colour);
  const blocked = !check.ok || busy;

  // the preview URL is ours to free once it is replaced or the editor closes
  useEffect(() => {
    const url = draft.file ? draft.photo : null;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [draft.file, draft.photo]);

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={e => {
        e.preventDefault();
        if (!blocked) onSave();
      }}
    >
      <div className="relative w-fit">
        <button
          ref={menu.trigger}
          type="button"
          onClick={() => setAvOpen(o => !o)}
          aria-label="Change profile picture"
          aria-haspopup="menu"
          aria-expanded={avOpen}
          className="group relative block cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-white"
        >
          <Round name={draft.username || who.username} photo={draft.photo} colour={draft.colour} size={104} />
          <span aria-hidden className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-full bg-[rgba(10,8,10,.62)] text-[12px] font-extrabold text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
            <Camera size={20} /> Change
          </span>
        </button>
        <input
          ref={input}
          type="file"
          accept={PHOTO_TYPES.join(',')}
          className="sr-only"
          tabIndex={-1}
          onChange={e => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            const why = photoProblem(f);
            setFileErr(why);
            if (!why) set({ file: f, photo: URL.createObjectURL(f) });
          }}
        />
        {avOpen && (
          <div ref={menu.menu} role="menu" aria-label="Profile picture" onKeyDown={menu.onKeyDown}
               className="absolute left-0 top-full z-30 mt-2 flex w-64 flex-col rounded-[10px] border border-white/14 bg-raised p-1.5 shadow-panel">
            <button type="button" role="menuitem" onClick={() => { setAvOpen(false); input.current?.click(); }}
                    className="flex h-9.5 cursor-pointer items-center gap-2.5 rounded-control px-2.5 text-meta font-bold hover:bg-white/8">
              <Upload /> Upload photo…
            </button>
            <span className="px-2.5 pb-1 pt-2 text-micro font-bold text-white/55">Or use a colour</span>
            <div className="flex gap-2 px-2.5 pb-2 pt-0.5">
              {SWATCHES.map(([key, label, colour]) => {
                const on = !draft.photo && sw[0] === key;
                return (
                  <button key={key} type="button" role="menuitemradio" aria-checked={on} aria-label={label}
                          onClick={() => { set({ colour: key as Swatch, photo: null, file: null }); setAvOpen(false); }}
                          className="h-7 w-7 cursor-pointer rounded-full"
                          style={{ background: colour, boxShadow: on ? '0 0 0 2px var(--color-raised), 0 0 0 4px #fff' : undefined }} />
                );
              })}
            </div>
            {draft.photo && (
              <button type="button" role="menuitem" onClick={() => { set({ photo: null, file: null }); setAvOpen(false); }}
                      className="flex h-9.5 cursor-pointer items-center gap-2.5 rounded-control border-t border-white/8 px-2.5 text-meta font-bold text-[#FF9A9A] hover:bg-coral/12">
                <Trash /> Remove photo
              </button>
            )}
          </div>
        )}
      </div>
      {fileErr && <p className="m-0 -mt-2 text-meta text-[#FF9A9A]">{fileErr}</p>}

      <label className="flex flex-col gap-1.5">
        <span className="text-meta font-bold text-white/70">Username</span>
        <span className="relative block">
          <span aria-hidden className="pointer-events-none absolute left-3 top-0 flex h-11 items-center text-[16px] font-extrabold text-white/45">@</span>
          <input
            value={draft.username}
            onChange={e => set({ username: cleanName(e.target.value) })}
            maxLength={NAME_MAX}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={!check.ok}
            aria-describedby="pf-name-msg"
            className={`${FIELD} h-11 pl-7.5 pr-3 text-[16px] font-extrabold`}
            style={{ borderColor: check.tone === 'bad' ? 'rgba(255,113,113,.7)' : 'rgba(255,255,255,.16)' }}
          />
        </span>
        <span id="pf-name-msg" aria-live="polite" className="min-h-4 text-[12px] font-bold"
              style={{ color: check.tone === 'bad' ? '#FF9A9A' : check.tone === 'good' ? '#7BDCA0' : 'rgba(255,255,255,.45)' }}>
          {check.msg}
        </span>
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="flex justify-between text-meta font-bold text-white/70">
          <span>Bio</span>
          <span aria-live="polite" className="font-semibold tabular-nums text-white/50">{draft.bio.length} / {BIO_MAX}</span>
        </span>
        <textarea rows={3} value={draft.bio} maxLength={BIO_MAX} onChange={e => set({ bio: e.target.value })}
                  className={`${FIELD} resize-y border-white/16 px-3 py-2.5 text-[15px]`} />
      </label>

      <div role="radiogroup" aria-labelledby="pf-vis" className="flex flex-col gap-2">
        <span id="pf-vis" className="text-meta font-bold text-white/70">Who can see your profile</span>
        {VIS.map(([value, label, help]) => {
          const on = draft.visibility === value;
          return (
            <button key={value} type="button" role="radio" aria-checked={on} onClick={() => set({ visibility: value })}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-[10px] border p-3 text-left focus-visible:outline-2 focus-visible:outline-white ${
                      on ? 'border-white/40 bg-white/5' : 'border-white/12 hover:border-white/25'}`}>
              <span aria-hidden className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2"
                    style={{ borderColor: on ? 'var(--color-coral)' : 'rgba(255,255,255,.4)' }}>
                {on && <span className="h-1.5 w-1.5 rounded-full bg-coral" />}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="text-[14px] font-extrabold">{label}</span>
                <span className="text-[13px] leading-snug text-white/60">{help}</span>
              </span>
            </button>
          );
        })}
      </div>

      {error && <p className="m-0 text-meta font-bold text-[#FF9A9A]">{error}</p>}

      <div className="flex gap-2.5">
        <button type="button" onClick={onCancel} className={`${OUTLINE} flex-1`}>Cancel</button>
        <button type="submit" aria-disabled={blocked} className={`${CORAL_BTN} flex-1 ${blocked ? 'cursor-default opacity-45 hover:bg-coral' : ''}`}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}
