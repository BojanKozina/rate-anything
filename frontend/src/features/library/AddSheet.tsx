import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ChevronLeft, ChevronRight, Close } from '@/components/icons';
import { Spinner } from '@/components/controls';
import { useDialog } from '@/components/overlay';
import { CATEGORIES } from '@/features/home/homeData';
import { SOURCE, STATUS, enrichHit, errText, saveCatalogItem, searchMedia, searchable } from './api';
import type { LibraryItem, MediaType, SearchHit } from './api';

const TYPES: { type: MediaType; label: string; blurb: string }[] = [
  { type: 'game', label: 'Game', blurb: 'Something you’ve played or want to play' },
  { type: 'movie', label: 'Movie', blurb: 'A film or show you’ve watched or want to' },
  { type: 'book', label: 'Book', blurb: 'Something you’ve read or want to read' }
];
const accent = (t: MediaType) => CATEGORIES[`${t}s` as keyof typeof CATEGORIES].accent;

/** IGDB lists announced-but-unreleased games; say so instead of showing a bare year. */
const releaseLabel = (hit: SearchHit) => {
  if (!hit.releaseDate) return { text: 'To be announced', upcoming: true };
  const upcoming = new Date(hit.releaseDate) > new Date();
  return { text: upcoming ? `${hit.year} · Upcoming` : (hit.year ?? ''), upcoming };
};

type Props = {
  open: boolean;
  preset?: MediaType | null;
  library: LibraryItem[];
  onClose: () => void;
};

export default function AddSheet({ open, preset, library, onClose }: Props) {
  const navigate = useNavigate();
  const [type, setType] = useState<MediaType | null>(preset ?? null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [added, setAdded] = useState<Record<string, number>>({});
  // Anything started or finished is hidden: re-adding it is never what you want.
  // Backlog items stay visible so the shelf is browsable from here, marked as added.
  const [owned, setOwned] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState('');
  const [err, setErr] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(0);

  // seed from the shelf so things added in an earlier session already read "Added"
  useEffect(() => {
    if (!open) return;
    setType(preset ?? null);
    setQuery('');
    setHits([]);
    setErr('');
    const shelved = library.filter(i => i.externalId);
    setOwned(
      new Set(shelved.filter(i => i.status !== STATUS.notStarted).map(i => i.externalId!))
    );
    setAdded(
      Object.fromEntries(
        shelved
          .filter(i => i.status === STATUS.notStarted)
          .map(i => [i.externalId!, i.mediaId] as const)
      )
    );
  }, [open, preset, library]);

  const panel = useDialog(open, onClose);

  useEffect(() => {
    if (open && type) input.current?.focus();
  }, [open, type]);

  const run = useCallback(async (q: string, force: boolean) => {
    // functions.invoke takes no AbortSignal, so stale replies are dropped on
    // arrival instead: only the newest request is allowed to set state
    const ticket = ++latest.current;
    setBusy(true);
    setErr('');
    try {
      const results = await searchMedia(type!, q, force);
      if (ticket !== latest.current) return;
      setHits(results);
    } catch (e) {
      if (ticket !== latest.current) return;
      setErr(errText(e, 'Search failed.'));
      setHits([]);
    } finally {
      if (ticket === latest.current) setBusy(false);
    }
    // `type` is read inside, so it has to be a dependency: with an empty array this
    // kept the type the sheet was first opened with and searched the wrong provider.
  }, [type]);

  // debounced so typing doesn't fire a request per keystroke
  useEffect(() => {
    if (!type || query.trim().length < 2) {
      latest.current++;
      setBusy(false);
      setHits([]);
      return;
    }
    if (!searchable(type)) return; // Open Library not wired yet
    const t = setTimeout(() => run(query.trim(), false), 350);
    return () => clearTimeout(t);
  }, [query, type, run]);

  /** Opening a result saves the catalog rows but shelves nothing — the details page
   *  carries the button that actually adds it. */
  async function openHit(hit: SearchHit) {
    if (!type || opening) return;
    setErr('');
    setOpening(hit.externalId);
    try {
      const id = await saveCatalogItem(type, SOURCE[type], await enrichHit(type, hit));
      if (type === 'book') return; // no details route for books yet
      onClose();
      navigate(`/${type}s/${id}`);
    } catch (e) {
      setErr(errText(e, 'Could not open that.'));
    } finally {
      setOpening('');
    }
  }

  const visible = hits.filter(h => !owned.has(h.externalId));
  const hiddenCount = hits.length - visible.length;

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-30 bg-ground/45 backdrop-blur-[3px]"
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-sheet-title"
        className="fixed bottom-27 left-1/2 z-35 w-[min(440px,100%-32px)] -translate-x-1/2 rounded-panel border border-white/12 bg-panel/94 p-5 shadow-lifted"
      >
        <div className="mb-4 flex items-center gap-3">
          {type && !preset && (
            <button type="button" onClick={() => setType(null)} aria-label="Back" className="cursor-pointer text-title leading-none text-ink-muted hover:text-white">
              <ChevronLeft />
            </button>
          )}
          <h2 id="add-sheet-title" className="flex-1 text-title font-extrabold">
            {type ? `Add a ${type}` : 'Add to your shelves'}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="cursor-pointer text-lead leading-none text-ink-muted hover:text-white">
            <Close />
          </button>
        </div>

        {!type ? (
          <div className="flex flex-col gap-2">
            {TYPES.map(t => (
              <button
                key={t.type}
                type="button"
                onClick={() => setType(t.type)}
                className="flex cursor-pointer items-center gap-3.5 rounded-panel border border-white/8 p-3 text-left transition-colors hover:bg-white/5"
              >
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-card text-lead font-extrabold"
                  style={{
                    background: `color-mix(in oklab, ${accent(t.type)} 16%, transparent)`,
                    color: accent(t.type)
                  }}
                >
                  {t.label[0]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-bold">{t.label}</span>
                  <span className="block truncate text-meta text-ink-muted">{t.blurb}</span>
                </span>
                <ChevronRight className="text-ink-muted" />
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="relative">
              <input
                ref={input}
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder={`Search ${type}s…`}
                aria-label={`Search ${type}s`}
                className="ra-field h-11.5 w-full rounded-card border border-line bg-sunk pl-3.5 pr-20 text-body text-white outline-none placeholder:text-ink-faint transition-[border-color,box-shadow] duration-150 focus:border-coral focus:shadow-ring"
              />
              <div className="absolute inset-y-0 right-3 flex items-center gap-2">
                {busy && <Spinner label="Searching" />}
                {query && (
                  <button
                    type="button"
                    onClick={() => { setQuery(''); input.current?.focus(); }}
                    aria-label="Clear search"
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-body text-white/45 hover:bg-white/10 hover:text-white"
                  >
                    <Close size={14} />
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3 flex max-h-80 flex-col gap-1.5 overflow-y-auto">
              {!searchable(type) && (
                <p className="py-6 text-center text-meta text-ink-faint">
                  Open Library search isn’t wired up yet.
                </p>
              )}
              {err && <p className="py-2 text-meta text-coral-soft">{err}</p>}
              {busy && <p className="py-6 text-center text-meta text-ink-faint">Searching…</p>}
              {!busy && !err && searchable(type) && query.trim().length >= 2 && !visible.length && (
                <p className="py-6 text-center text-meta text-ink-faint">
                  {hiddenCount
                    ? `Already on your shelf${hiddenCount > 1 ? ` (${hiddenCount} matches)` : ''}.`
                    : 'No matches. Try another title.'}
                </p>
              )}

              {visible.map(hit => {
                const on = !!added[hit.externalId];
                const release = releaseLabel(hit);
                return (
                  <div key={hit.externalId} className="flex items-center gap-3 rounded-control p-1.5 hover:bg-white/4">
                    {hit.cover ? (
                      <img src={hit.cover} alt="" loading="lazy" className="h-12 w-9 shrink-0 rounded-control object-cover" />
                    ) : (
                      <div className="h-12 w-9 shrink-0 rounded-control bg-white/8" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-body font-bold">{hit.title}</p>
                      <p className="text-meta" style={{ color: release.upcoming ? 'var(--color-gold)' : 'var(--color-ink-muted)' }}>
                        {release.text}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openHit(hit)}
                      disabled={!!opening}
                      className={`shrink-0 whitespace-nowrap rounded-control px-3 py-1.5 text-meta font-semibold transition-colors not-disabled:cursor-pointer disabled:cursor-wait disabled:opacity-60 ${
                        on
                          ? 'border border-status-finished/50 bg-status-finished/18 text-status-finished'
                          : 'bg-white text-ink-inverse hover:bg-white/90'
                      }`}
                    >
                      {opening === hit.externalId ? 'Opening…' : on ? 'On your shelf' : 'Open'}
                    </button>
                  </div>
                );
              })}

              {!busy && searchable(type) && visible.length > 0 && (
                <div className="mt-1 flex items-center justify-end border-t border-white/8 pt-2.5">
                  <button
                    type="button"
                    onClick={() => run(query.trim(), true)}
                    className="cursor-pointer text-meta font-semibold text-coral hover:text-coral-hover hover:underline"
                  >
                    Search deeper
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
