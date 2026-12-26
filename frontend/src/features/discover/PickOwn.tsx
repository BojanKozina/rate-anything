import { useEffect, useMemo, useRef, useState } from 'react';
import { CORAL, Cover, Spinner } from '@/components/controls';
import { Check, Close } from '@/components/icons';
import type { LibraryItem } from '@/features/library/api';
import { NO_FILTERS, searchCatalog } from '@/features/library/catalogSearch';
import type { CatalogHit } from '@/features/library/catalogSearch';
import { titled } from '@/features/library/menuTag';
import { STATUS } from '@/features/library/shelf';
import { MEDIUM_NAME } from './api';
import { MAX_OWN } from './hub';
import type { HubSeed } from './hub';

const FULL = 'Six is the most. Take one out first.';
const TICK = 'flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-[5px] bg-coral text-ink-inverse';

/** Your finished titles with four stars or more, highest first. */
const bestRated = (items: readonly LibraryItem[]) =>
  items.filter(i => i.status === STATUS.finished && i.rating >= 4).sort((a, b) => b.rating - a.rating).slice(0, 24);

/** Takes the place of Discover's panel: choose what the map grows from. */
export function PickOwn({ items, picks, onChange, onDraw, onClose }: {
  items: LibraryItem[];
  picks: HubSeed[];
  onChange: (next: HubSeed[]) => void;
  onDraw: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [got, setGot] = useState<{ q: string; hits: CatalogHit[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [tooMany, setTooMany] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const best = useMemo(() => bestRated(items), [items]);
  const q = text.trim();
  const full = picks.length >= MAX_OWN;
  const has = (id: number) => picks.some(p => p.id === id);

  useEffect(() => field.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    setFailed(false);
    if (!q) return setGot(null);
    let live = true;
    const t = setTimeout(() => {
      searchCatalog(q, NO_FILTERS, 12).then(
        page => live && setGot({ q, hits: page.items }),
        e => {
          console.error('[RateAnything] search failed', e);
          if (live) setFailed(true);
        }
      );
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [q, round]);

  // Escape empties the search first, then closes. An open menu or dialog goes before either.
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[role="dialog"],[role="menu"]')) return;
      if (text) setText('');
      else onClose();
    };
    window.addEventListener('keydown', onEsc, true);
    return () => window.removeEventListener('keydown', onEsc, true);
  }, [text, onClose]);

  const toggle = (t: HubSeed) => {
    const on = has(t.id);
    setTooMany(!on && full);
    if (on) onChange(picks.filter(p => p.id !== t.id));
    else if (!full) onChange([...picks, t]);
  };

  return (
    <section
      aria-label="Pick your own"
      className="tmap-part flex w-96 shrink-0 flex-col border-l border-ink/8 px-8 pb-6 pt-5 max-[1180px]:w-[290px] max-[1180px]:px-5 max-[1180px]:pb-4 max-[1180px]:pt-3.5"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-[26px] font-bold tracking-[-0.025em] max-[1180px]:text-[22px]">Pick your own</h2>
        <button type="button" aria-label="Close" onClick={onClose} className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-control border border-ink/20 transition-colors hover:border-ink/50"><Close size={14} /></button>
      </div>
      <div role="group" aria-label={`${picks.length} of ${MAX_OWN} picked`} className="mb-1.5 mt-4 grid shrink-0 grid-cols-6 gap-2 max-[1180px]:mb-0.5 max-[1180px]:mt-3 max-[1180px]:gap-1.5">
        {Array.from({ length: MAX_OWN }, (_, i) => {
          const p = picks[i];
          return (
            // never disabled: taking out the last one would drop the keyboard's place
            <button
              key={i}
              type="button"
              {...(p && titled({ mediaId: p.id, ...p }))}
              aria-label={p ? `Take out ${p.title}` : 'Empty spot'}
              aria-disabled={!p || undefined}
              tabIndex={p ? 0 : -1}
              onClick={() => p && toggle(p)}
              className={`group relative aspect-3/4 overflow-hidden rounded-[5px] bg-ink/7 ${p ? 'cursor-pointer' : ''}`}
            >
              {p && <>
                <Cover src={p.cover} alt={p.title} className="h-full w-full" />
                <span className="absolute inset-0 flex items-center justify-center bg-ground/72 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"><Close size={14} /></span>
              </>}
            </button>
          );
        })}
      </div>
      <div className="-mx-3 min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-1 scrollbar-thin [scrollbar-color:rgba(244,239,234,.22)_transparent]">
        <div className="relative mt-3">
          <input
            ref={field} type="text" value={text} maxLength={100} autoComplete="off" spellCheck={false}
            placeholder="Search any title" aria-label="Search any title"
            onChange={e => setText(e.target.value)}
            className="h-11 w-full rounded-control border border-ink/20 bg-sunk pl-4 pr-11 text-[15px] font-semibold placeholder:text-ink/60"
          />
          {text && (
            <span className="absolute inset-y-0 right-2 flex items-center">
              {q && got?.q !== q && !failed
                ? <span className="mr-1.5 flex"><Spinner label="Searching" /></span>
                : <button type="button" aria-label="Clear the search" onClick={() => { setText(''); field.current?.focus(); }} className="flex h-7 w-7 cursor-pointer items-center justify-center text-ink/72 hover:text-ink"><Close size={12} /></button>}
            </span>
          )}
        </div>
        {failed ? (
          <div role="alert" className="py-6">
            <b className="text-[19px]">Couldn’t search</b>
            <p className="mt-2 text-[15px] text-ink/74">Check your connection. <button type="button" onClick={() => setRound(r => r + 1)} className="cursor-pointer font-bold text-ink underline underline-offset-4">Try again</button></p>
          </div>
        ) : q ? got && (got.hits.length ? (
          <div className="-mx-2 mt-3">
            {got.hits.map(h => {
              const on = has(h.id);
              return (
                <button
                  key={h.id}
                  type="button"
                  {...titled({ ...h, mediaId: h.id })}
                  aria-pressed={on}
                  // the rating is the shelf's own: what is asked about a title is kept, and shared with the usual map
                  onClick={() => toggle({ id: h.id, title: h.title, type: h.type, cover: h.cover, rating: items.find(i => i.mediaId === h.id)?.rating ?? 0 })}
                  className={`grid w-full cursor-pointer grid-cols-[42px_minmax(0,1fr)_auto] items-center gap-3.5 rounded-control px-2 py-1.5 text-left text-[14px] hover:bg-ink/6 ${full && !on ? 'opacity-42' : ''}`}
                >
                  <Cover src={h.cover} alt={h.title} className="h-14 w-10.5 rounded-[4px]" />
                  <span className="min-w-0">
                    <b className="line-clamp-2 text-[15px] leading-tight">{h.title}</b>
                    <span className="text-ink/62">{MEDIUM_NAME[h.type]}{h.releaseDate && `, ${h.releaseDate.slice(0, 4)}`}</span>
                  </span>
                  {on && <span className={TICK}><Check /></span>}
                </button>
              );
            })}
          </div>
        ) : (
          <div role="status" className="py-6">
            <b className="text-[19px] tracking-[-0.015em] [overflow-wrap:anywhere]">Nothing called “{got.q}”</b>
            <p className="mt-2 text-[15px] leading-normal text-ink/74">Check the spelling, or try part of the name.</p>
          </div>
        )) : best.length > 0 && <>
          <h3 className="mb-3 mt-5 text-[15px] font-bold max-[1180px]:mb-2.5 max-[1180px]:mt-3.5">Your best rated</h3>
          <div className="grid grid-cols-4 gap-2.5 max-[1180px]:gap-2">
            {best.map(b => {
              const on = has(b.mediaId);
              return (
                <button
                  key={b.mediaId}
                  type="button"
                  {...titled(b)}
                  title={b.title}
                  aria-label={b.title}
                  aria-pressed={on}
                  onClick={() => toggle({ id: b.mediaId, title: b.title, type: b.type, cover: b.cover, rating: b.rating })}
                  className={`relative cursor-pointer rounded-md ${on ? 'ring-3 ring-coral' : 'motion-safe:transition-transform motion-safe:hover:-translate-y-0.5'} ${full && !on ? 'opacity-42' : ''}`}
                >
                  <Cover src={b.cover} alt={b.title} className="aspect-3/4 w-full rounded-md" />
                  {on && <span className={`${TICK} absolute bottom-1.5 right-1.5`}><Check /></span>}
                </button>
              );
            })}
          </div>
        </>}
      </div>
      <div className="flex flex-col gap-2.5 border-t border-ink/12 pt-3.5 max-[1180px]:gap-2 max-[1180px]:pt-2.5">
        <p role="status" className="line-clamp-2 text-[15px] leading-snug text-ink/80 max-[1180px]:text-[14px]">
          {tooMany && full ? FULL : !picks.length ? 'Choose what the map grows from.' : `Grows from ${picks.length === 1 ? picks[0].title : `${picks.length} titles`}.`}
        </p>
        <button type="button" disabled={!picks.length} onClick={onDraw} className={`${CORAL} h-10 text-[14px] disabled:cursor-default disabled:opacity-45 disabled:hover:bg-coral`}>Draw my map</button>
      </div>
    </section>
  );
}
