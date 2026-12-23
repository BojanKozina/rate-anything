/**
 * The profile's left column: who this is, and on your own profile the form that
 * edits it.
 */
import { LINK, SMALL } from '@/components/controls';
import { useEffect, useState } from 'react';
import { CORAL, EDGE } from '@/features/media/parts';
import { BIO_MAX, NAME_MAX, SWATCHES, cleanName, initialOf, swatchOf } from './data';
import type { NameCheck, Swatch } from './data';
import { photoProblem, PHOTO_TYPES } from './api';
import type { Header, Visibility } from './api';
import { Choice } from './safetyUi';

export type Draft = {
  username: string;
  bio: string;
  visibility: Visibility;
  colour: string | null;
  /** A URL already saved, or a local preview of `file`. */
  photo: string | null;
  /** Picked but not uploaded: that happens on Save. */
  file: File | null;
};

export const newDraft = (h: Header): Draft => ({
  username: h.username, bio: h.bio, visibility: h.visibility, colour: h.colour, photo: h.photo, file: null
});

/** The round avatar the sidebar layout uses. */
export function Round({ name, photo, colour, size }: { name: string; photo: string | null; colour: string | null; size: number }) {
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full font-bold text-[#151213]"
      style={{
        width: size, height: size, fontSize: Math.round(size * 0.43),
        background: photo ? `url(${photo}) center/cover no-repeat, var(--color-raised)` : swatchOf(name, colour)[2]
      }}
    >
      {photo ? '' : initialOf(name)}
    </span>
  );
}

/** One line of the stats list; the Friends and Dev Console buttons share it. */
export const STAT = 'flex h-11.5 w-full shrink-0 items-center gap-2.5 border-b border-ink/9 text-[15px] text-ink/70 [&_b]:ml-auto [&_b]:text-[17px] [&_b]:text-ink [&_b]:tabular-nums';

export function SideView({ header, mine, stats, action, after }: { header: Header; mine: boolean; stats: [string, string][]; action: React.ReactNode; /** The Friends row and what follows it. */ after?: React.ReactNode }) {
  const bio = header.bio || (mine ? 'No bio yet. Tell people what you’re into.' : '');
  return (
    <>
      <Face name={header.username} photo={header.photo} colour={header.colour} />
      <h1 className="text-[27px] font-bold leading-tight tracking-[-0.02em] [overflow-wrap:anywhere]">{header.username}</h1>
      {bio && <p className={`-mt-1.5 mb-1 text-[16px] leading-normal [overflow-wrap:anywhere] ${header.bio ? '' : 'text-ink/55'}`}>{bio}</p>}
      {action}
      <dl className="mt-1 flex flex-col">
        {stats.map(([label, value]) => (
          <div key={label} className={STAT}><dt>{label}</dt><dd className="contents"><b>{value}</b></dd></div>
        ))}
        {after}
      </dl>
    </>
  );
}

const Face = (p: { name: string; photo: string | null; colour: string | null }) => (
  <span className="mb-1.5 max-[1180px]:-mb-5 max-[1180px]:origin-top-left max-[1180px]:scale-[.76]"><Round {...p} size={116} /></span>
);

const VIS: [Visibility, string, string][] = [
  ['public', 'Public', 'Anyone can see your diary, reviews and shelves.'],
  ['friends', 'Friends', 'Only friends see your diary, reviews and shelves.'],
  ['private', 'Only me', 'Others only see your name and avatar.']
];

const LABEL = 'block text-[14px] font-bold text-ink/72';
const NOTE = 'text-[13px] font-semibold leading-[1.35]';
const FIELD = 'mt-2 w-full rounded-[9px] border border-ink/20 bg-[#1a1617] text-ink outline-none! transition-colors focus-within:border-coral focus:border-coral';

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
  const [fileErr, setFileErr] = useState('');
  const name = draft.username || who.username;
  const current = swatchOf(name, draft.colour)[0];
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
      className="flex flex-col gap-4"
      onSubmit={e => {
        e.preventDefault();
        if (!blocked) onSave();
      }}
    >
      <Face name={name} photo={draft.photo} colour={draft.colour} />
      <div className="flex items-center gap-4">
        <label className={`${SMALL} relative flex items-center has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink`}>
          Upload photo
          <input
            type="file"
            accept={PHOTO_TYPES.join(',')}
            className="sr-only"
            onChange={e => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const why = photoProblem(f);
              setFileErr(why);
              if (!why) set({ file: f, photo: URL.createObjectURL(f) });
            }}
          />
        </label>
        {draft.photo && <button type="button" onClick={() => set({ photo: null, file: null })} className={LINK}>Remove</button>}
      </div>
      {fileErr && <p role="alert" className="-mt-2 text-meta text-coral-soft">{fileErr}</p>}

      <div role="group" aria-label="Avatar colour" className="flex gap-[11px]">
        {SWATCHES.map(([key, label, colour]) => {
          const on = !draft.photo && current === key;
          return (
            <button key={key} type="button" aria-pressed={on} aria-label={label} onClick={() => set({ colour: key as Swatch, photo: null, file: null })}
                    className={`aspect-square min-w-0 max-w-7.5 flex-1 cursor-pointer rounded-full ${on ? 'outline-3 outline-offset-3 outline-ink' : ''}`} style={{ background: colour }} />
          );
        })}
      </div>

      <label className={LABEL}>
        Username
        <span className={`${FIELD} flex h-11 items-center gap-1 px-[13px] text-[16px] font-semibold`}>
          <span aria-hidden className="text-ink/50">@</span>
          <input
            autoFocus
            value={draft.username}
            onChange={e => set({ username: cleanName(e.target.value) })}
            maxLength={NAME_MAX}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={!check.ok}
            aria-describedby="pf-name-msg"
            className="min-w-0 flex-1 bg-transparent outline-none!"
          />
        </span>
        <span id="pf-name-msg" aria-live="polite" className={`mt-1.5 block [overflow-wrap:anywhere] ${NOTE} ${check.tone === 'bad' ? 'text-coral-soft' : check.tone === 'good' ? 'text-mint' : 'text-ink/58'}`}>
          {check.msg}
        </span>
      </label>

      <label className={LABEL}>
        <span className="flex justify-between">Bio<span aria-live="polite" className={`tabular-nums text-ink/58 ${NOTE}`}>{BIO_MAX - draft.bio.length} left</span></span>
        <textarea rows={4} value={draft.bio} maxLength={BIO_MAX} placeholder="What are you into?" onChange={e => set({ bio: e.target.value })}
                  className={`${FIELD} resize-none px-[13px] py-[11px] text-[15px] font-normal leading-[1.45]`} />
      </label>

      <div role="radiogroup" aria-labelledby="pf-vis" className={LABEL}>
        <span id="pf-vis">Who can see your profile</span>
        {VIS.map(([value, label, help]) => (
          <Choice key={value} on={draft.visibility === value} label={label} help={help} onPick={() => set({ visibility: value })} />
        ))}
      </div>

      {error && <p role="alert" className="text-meta font-bold text-coral-soft">{error}</p>}

      <div className="flex gap-2.5">
        <button type="button" onClick={onCancel} className={`${EDGE} flex-1`}>Cancel</button>
        <button type="submit" aria-disabled={blocked} className={`${CORAL} flex-1 ${blocked ? 'cursor-default opacity-45' : ''}`}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}
