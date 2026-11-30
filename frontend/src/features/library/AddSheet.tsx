import { useCallback, useEffect, useRef, useState } from 'react';
import { CATEGORIES } from '@/features/home/homeData';
import { addToLibrary, isSearchCached, removeFromLibrary, searchGames } from './api';
import type { MediaType, SearchHit } from './api';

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
  userId: string;
  onClose: () => void;
  onAdded: () => void;
};

export default function AddSheet({ open, preset, userId, onClose, onAdded }: Props) {
  const [type, setType] = useState<MediaType | null>(preset ?? null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [added, setAdded] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [err, setErr] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setType(preset ?? null);
    setQuery('');
    setHits([]);
    setErr('');
  }, [open, preset]);

  useEffect(() => {
    if (open && type) input.current?.focus();
  }, [open, type]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const run = useCallback(async (q: string, force: boolean) => {
    setBusy(true);
    setErr('');
    try {
      setFromCache(!force && isSearchCached(q));
      setHits(await searchGames(q, force));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Search failed.');
      setHits([]);
    } finally {
      setBusy(false);
    }
  }, []);

  // debounced so typing doesn't fire a request per keystroke
  useEffect(() => {
    if (!type || query.trim().length < 2) return setHits([]);
    if (type !== 'game') return; // TMDb / Open Library not wired yet
    const t = setTimeout(() => run(query.trim(), false), 350);
    return () => clearTimeout(t);
  }, [query, type, run]);

  async function toggle(hit: SearchHit) {
    if (!type) return;
    setErr('');
    try {
      if (added[hit.externalId]) {
        await removeFromLibrary(userId, added[hit.externalId]);
        setAdded(a => {
          const next = { ...a };
          delete next[hit.externalId];
          return next;
        });
      } else {
        const id = await addToLibrary(userId, type, 'igdb', hit);
        setAdded(a => ({ ...a, [hit.externalId]: id }));
      }
      onAdded();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save that.');
    }
  }

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-30 bg-[#040406]/45 backdrop-blur-[3px]"
        onClick={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        className="fixed bottom-27 left-1/2 z-35 w-[min(440px,100%-32px)] -translate-x-1/2 rounded-[20px] border border-white/12 bg-[#120F14]/94 p-5 shadow-[0_30px_80px_rgba(0,0,0,.6)]"
      >
        <div className="mb-4 flex items-center gap-3">
          {type && !preset && (
            <button type="button" onClick={() => setType(null)} aria-label="Back" className="cursor-pointer text-[20px] leading-none text-[#A39C9C] hover:text-white">
              ‹
            </button>
          )}
          <h2 className="flex-1 text-[20px] font-extrabold">
            {type ? `Add a ${type}` : 'Add to your shelves'}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="cursor-pointer text-[18px] leading-none text-[#A39C9C] hover:text-white">
            ✕
          </button>
        </div>

        {!type ? (
          <div className="flex flex-col gap-2">
            {TYPES.map(t => (
              <button
                key={t.type}
                type="button"
                onClick={() => setType(t.type)}
                className="flex cursor-pointer items-center gap-3.5 rounded-xl border border-white/8 p-3 text-left transition-colors hover:bg-white/5"
              >
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-[18px] font-extrabold"
                  style={{ background: `${accent(t.type)}29`, color: accent(t.type) }}
                >
                  {t.label[0]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-bold">{t.label}</span>
                  <span className="block truncate text-[13px] text-[#A39C9C]">{t.blurb}</span>
                </span>
                <span className="text-[18px] text-[#A39C9C]">›</span>
              </button>
            ))}
          </div>
        ) : (
          <>
            <input
              ref={input}
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={`Search ${type}s…`}
              className="ra-field h-11.5 w-full rounded-[10px] border border-[#2E2828] bg-[#161212] px-3.5 text-[15px] text-white outline-none placeholder:text-[#6F6868] transition-[border-color,box-shadow] duration-150 focus:border-[#FF7171] focus:shadow-[0_0_0_3px_#FF717138]"
            />

            <div className="mt-3 flex max-h-80 flex-col gap-1.5 overflow-y-auto">
              {type !== 'game' && (
                <p className="py-6 text-center text-[13px] text-[#8A8383]">
                  {type === 'movie' ? 'TMDb' : 'Open Library'} search isn’t wired up yet.
                </p>
              )}
              {err && <p className="py-2 text-[13px] text-[#FF8A8A]">{err}</p>}
              {busy && <p className="py-6 text-center text-[13px] text-[#8A8383]">Searching…</p>}
              {!busy && !err && type === 'game' && query.trim().length >= 2 && !hits.length && (
                <p className="py-6 text-center text-[13px] text-[#8A8383]">No matches. Try another title.</p>
              )}

              {hits.map(hit => {
                const on = !!added[hit.externalId];
                const release = releaseLabel(hit);
                return (
                  <div key={hit.externalId} className="flex items-center gap-3 rounded-lg p-1.5 hover:bg-white/4">
                    {hit.cover ? (
                      <img src={hit.cover} alt="" className="h-12 w-9 shrink-0 rounded object-cover" />
                    ) : (
                      <div className="h-12 w-9 shrink-0 rounded bg-white/8" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-bold">{hit.title}</p>
                      <p className="text-[12px]" style={{ color: release.upcoming ? '#F5C451' : '#A39C9C' }}>
                        {release.text}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggle(hit)}
                      className={`shrink-0 cursor-pointer rounded-full px-3 py-1.5 text-[13px] font-semibold transition-colors ${
                        on
                          ? 'border border-[#78C896]/50 bg-[#78C896]/18 text-[#9BE3B4]'
                          : 'bg-white text-[#111] hover:bg-white/90'
                      }`}
                    >
                      {on ? 'Added ✓' : '+ Add'}
                    </button>
                  </div>
                );
              })}

              {!busy && type === 'game' && hits.length > 0 && (
                <div className="mt-1 flex items-center justify-between gap-3 border-t border-white/8 pt-2.5">
                  <span className="text-[12px] text-[#6F6868]">
                    {fromCache ? 'Reused from this session' : `${hits.length} from IGDB`}
                  </span>
                  <button
                    type="button"
                    onClick={() => run(query.trim(), true)}
                    className="cursor-pointer text-[12px] font-semibold text-[#FF7171] hover:text-[#FF9A9A] hover:underline"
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
