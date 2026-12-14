/**
 * Editing your own profile, in place.
 *
 * The draft lives in the page, not here: Top 4 is edited too and it sits below the
 * stats, so one of the two halves would otherwise have to reach into the other.
 * This file owns the header's markup, the avatar menu, the live username check and
 * the picker.
 */
import { useEffect, useMemo, useState } from 'react';
import { Camera, Trash, Upload } from '@/components/icons';
import { CORAL, DEAD, GHOST, MENU, QUIET, Cover } from '@/components/controls';
import { useDialog, useMenu } from '@/components/overlay';
import { matches } from '@/features/library/search';
import type { LibraryItem, MediaType } from '@/features/library/api';
import { BIO_MAX, NAME_MAX, SWATCHES, checkName, cleanName, initialOf, swatchOf } from './data';
import type { NameCheck, Swatch } from './data';
import { nameFree } from './api';
import type { Fav, Header } from './api';
import { KINDS } from './parts';

export type Draft = {
  username: string;
  bio: string;
  isPublic: boolean;
  colour: string | null;
  photo: string | null;
  favs: Fav[];
};

export const newDraft = (h: Header, favs: Fav[]): Draft => ({
  username: h.username, bio: h.bio, isPublic: h.isPublic, colour: h.colour, photo: h.photo, favs
});

const favKey = (favs: Fav[]) =>
  favs.map(f => `${f.kind}:${f.slot}:${f.mediaId}`).sort().join('|');

/** Whether the Top 4 needs rewriting, which is the one save that is not a patch. */
export const sameFavs = (a: Fav[], b: Fav[]) => favKey(a) === favKey(b);

/** Nothing changed means nothing to save, and a Save button that says so. */
export const isDirty = (d: Draft, h: Header, favs: Fav[]) =>
  d.username !== h.username || d.bio !== h.bio || d.isPublic !== h.isPublic ||
  d.colour !== h.colour || d.photo !== h.photo || !sameFavs(d.favs, favs);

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

export function Editor({
  who, draft, set, dirty, check, busy, error, onCancel, onSave
}: {
  who: Header;
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  dirty: boolean;
  check: NameCheck;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onSave: () => void;
}) {
  const [avOpen, setAvOpen] = useState(false);
  const menu = useMenu(avOpen, () => setAvOpen(false));
  const sw = swatchOf(draft.username || who.username, draft.colour);
  const canSave = dirty && check.ok && !busy;

  return (
    <div className="flex flex-wrap items-start gap-8">
      <div className="relative flex shrink-0 flex-col items-center gap-2.5">
        <button
          ref={menu.trigger}
          type="button"
          onClick={() => setAvOpen(o => !o)}
          aria-label="Change profile picture"
          aria-haspopup="menu"
          aria-expanded={avOpen}
          className="group relative flex h-33 w-33 cursor-pointer items-center justify-center rounded-[11px] text-[52px] font-extrabold text-ink-inverse"
          style={{
            background: draft.photo ? `url(${draft.photo}) center/cover no-repeat, var(--color-raised)` : sw[2],
            boxShadow: '0 0 0 4px var(--color-ground), 0 0 0 6px var(--color-coral)'
          }}
        >
          {draft.photo ? '' : initialOf(draft.username || who.username)}
          <span
            aria-hidden
            className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-[11px] bg-[rgba(10,8,10,.62)] text-micro font-extrabold text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
          >
            <Camera size={24} />
            Change
          </span>
          <span
            aria-hidden
            className="absolute bottom-0.5 right-0.5 flex h-9 w-9 items-center justify-center rounded-full border-[3px] border-ground bg-coral text-ink-inverse"
          >
            <Camera />
          </span>
        </button>

        {avOpen && (
          <div
            ref={menu.menu}
            role="menu"
            aria-label="Profile picture"
            onKeyDown={menu.onKeyDown}
            className={`${MENU} left-[-14px] top-37 w-65 motion-safe:animate-[pop_.16s_ease-out_both]`}
          >
            {/* The only thing here that needs a storage bucket and a crop step, so
                it is offered and plainly not ready rather than quietly missing. */}
            <span className="flex h-9.5 items-center gap-2.5 rounded-control px-2.5 text-meta font-bold text-white/40">
              <Upload />
              Upload photo…
              <span className="ml-auto text-micro font-extrabold">Soon</span>
            </span>

            <span className="px-2.5 pb-1 pt-2 text-micro font-bold text-white/55">
              Or use a colour
            </span>
            <div className="flex gap-2 px-2.5 pb-2 pt-0.5">
              {SWATCHES.map(([key, label, grad]) => {
                const on = !draft.photo && sw[0] === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="menuitemradio"
                    aria-checked={on}
                    aria-label={label}
                    data-current={on || undefined}
                    onClick={() => {
                      set({ colour: key as Swatch, photo: null });
                      setAvOpen(false);
                    }}
                    className="h-7 w-7 cursor-pointer rounded-full"
                    style={{ background: grad, boxShadow: on ? '0 0 0 2px var(--color-raised), 0 0 0 4px #fff' : undefined }}
                  />
                );
              })}
            </div>

            {draft.photo && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  set({ photo: null });
                  setAvOpen(false);
                }}
                className="flex h-9.5 cursor-pointer items-center gap-2.5 rounded-control border-t border-white/8 px-2.5 text-meta font-bold text-coral-soft hover:bg-coral/12"
              >
                <Trash />
                Remove photo
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex min-w-80 max-w-155 flex-1 flex-col gap-4.5">
        <label className="flex flex-col gap-1.5">
          <span className="text-meta font-bold text-white/70">Username</span>
          <span className="relative block">
            <span
              aria-hidden
              className="pointer-events-none absolute left-3.5 top-0 flex h-13 items-center text-[24px] font-extrabold text-white/45"
            >
              @
            </span>
            <input
              type="text"
              value={draft.username}
              onChange={e => set({ username: cleanName(e.target.value) })}
              maxLength={NAME_MAX}
              autoComplete="off"
              spellCheck={false}
              aria-describedby="pf-name-msg"
              aria-invalid={!check.ok}
              className={`${FIELD} h-13 pl-10 pr-3.5 text-[24px] font-extrabold tracking-[-0.01em]`}
              style={{ borderColor: check.ok ? 'rgba(255,255,255,.16)' : 'rgba(255,113,113,.7)' }}
            />
          </span>
          <span
            id="pf-name-msg"
            aria-live="polite"
            className="min-h-4 text-micro font-bold"
            style={{ color: check.tone === 'bad' ? '#FF9A9A' : check.tone === 'good' ? 'var(--color-mint)' : 'rgba(255,255,255,.5)' }}
          >
            {check.msg}
          </span>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="flex justify-between text-meta font-bold text-white/70">
            <span>Bio</span>
            <span
              aria-live="polite"
              className="font-semibold [font-variant-numeric:tabular-nums]"
              style={{ color: draft.bio.length > 140 ? 'var(--color-gold)' : 'rgba(255,255,255,.5)' }}
            >
              {draft.bio.length} / {BIO_MAX}
            </span>
          </span>
          <textarea
            rows={3}
            value={draft.bio}
            onChange={e => set({ bio: e.target.value })}
            maxLength={BIO_MAX}
            className={`${FIELD} resize-y border-white/16 px-3.5 py-3 text-body`}
          />
        </label>

        <div role="radiogroup" aria-label="Who can see your profile" className="flex flex-col gap-2">
          <span className="text-meta font-bold text-white/70">Who can see your ratings, reviews and shelves</span>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {[
              [true, 'Public', 'Anyone on RateAnything can see them.'],
              [false, 'Private', 'Only your friends can. Everyone else sees your name, photo and bio.']
            ].map(([value, label, help]) => {
              const on = draft.isPublic === value;
              return (
                <button
                  key={String(value)}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => set({ isPublic: value as boolean })}
                  className="flex cursor-pointer items-start gap-2.5 rounded-panel border-[1.5px] p-3.5 text-left"
                  style={{
                    borderColor: on ? 'var(--color-coral)' : 'rgba(255,255,255,.14)',
                    background: on ? 'rgba(255,113,113,.08)' : 'rgba(255,255,255,.03)'
                  }}
                >
                  <span
                    aria-hidden
                    className="mt-px flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border-2"
                    style={{ borderColor: on ? 'var(--color-coral)' : 'rgba(255,255,255,.4)' }}
                  >
                    <span className="h-2 w-2 rounded-full bg-coral" style={{ opacity: on ? 1 : 0 }} />
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="text-body font-extrabold">{label as string}</span>
                    <span className="text-meta leading-snug text-white/65">{help as string}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {error && <p className="text-meta font-bold text-coral-soft">{error}</p>}
      </div>

      <div className="ml-auto flex gap-2.5">
        <button type="button" onClick={onCancel} className={GHOST}>
          Cancel
        </button>
        <button type="button" onClick={onSave} disabled={!canSave} className={canSave ? CORAL : DEAD}>
          {busy ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </div>
  );
}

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
  kind: MediaType;
  items: LibraryItem[];
  /** Already in this column, so it cannot be picked twice. */
  taken: number[];
  onPick: (item: LibraryItem) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const panel = useDialog(true, onClose);
  const one = KINDS.find(k => k[0] === kind)![2];

  const found = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter(i => i.type === kind && !taken.includes(i.mediaId) && matches(i.search, needle)).slice(0, 60);
  }, [items, kind, taken, q]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-scrim/70 p-6 backdrop-blur-[6px]">
      <div
        ref={panel}
        role="dialog"
        aria-label={`Pick a favourite ${one}`}
        className="flex max-h-[70vh] w-full max-w-130 flex-col gap-3 rounded-panel border border-white/12 bg-raised p-4 shadow-lifted"
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-lead font-extrabold">Pick a favourite {one}</span>
          <button type="button" onClick={onClose} className={QUIET}>
            Cancel
          </button>
        </div>
        <input
          autoFocus
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder={`Search your ${one}s`}
          className={`${FIELD} h-10 border-white/16 px-3 text-body`}
        />
        {!found.length ? (
          <p className="py-8 text-center text-body text-white/55">
            {items.some(i => i.type === kind)
              ? 'Nothing left to pick here.'
              : `Shelve a ${one} first and it can go in your Top 4.`}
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
