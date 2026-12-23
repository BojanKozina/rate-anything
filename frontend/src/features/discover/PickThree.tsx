import { useEffect, useState } from 'react';
import { openAdd } from '@/app/layout/openAdd';
import { Cover } from '@/components/controls';
import { Skeleton } from '@/components/Skeleton';
import { STATUS, setShelfState } from '@/features/library/api';
import type { LibraryItem } from '@/features/library/api';
import { NO_FILTERS, searchCatalog } from '@/features/library/catalogSearch';
import type { CatalogHit } from '@/features/library/catalogSearch';
import { errText } from '@/features/library/labels';
import { DISCOVER_AT } from '@/features/home/homeData';
import { MEDIUM_NAME } from './api';

const WORDS = ['no more', 'one more thing', 'two more things', 'three things'];

/** Discover before there is anything to work from. The third pick saves all of them. */
export function PickThree({ userId, items }: { userId: string; items: LibraryItem[] }) {
  const need = Math.max(1, DISCOVER_AT - items.length);
  const [shown, setShown] = useState<CatalogHit[] | null>(null);
  const [picked, setPicked] = useState<CatalogHit[]>([]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    // the best known of each, taken in turns
    Promise.all((['movie', 'game', 'book'] as const).map(type => searchCatalog('', { ...NO_FILTERS, type, status: 'none' }, 4)))
      .then(pages => alive && setShown([0, 1, 2, 3].flatMap(i => pages.map(p => p.items[i]).filter(Boolean))))
      .catch(e => {
        if (!alive) return;
        setShown([]);
        setErr(errText(e, 'Could not load titles to pick from.'));
      });
    return () => {
      alive = false;
    };
  }, []);

  const toggle = async (hit: CatalogHit) => {
    if (saving) return;
    const next = picked.includes(hit) ? picked.filter(p => p !== hit) : [...picked, hit];
    setPicked(next);
    setErr('');
    if (next.length < need) return;
    setSaving(true);
    try {
      // one at a time: the last one is what unlocks the page, and by then the others are in
      for (const p of next)
        await setShelfState(userId, p.id, { status: STATUS.finished, finished: { at: null, precision: null }, rating: 5 });
    } catch (e) {
      setErr(errText(e, 'Could not save those. Try again.'));
      setPicked([]);
    } finally {
      setSaving(false);
    }
  };

  const slots = [...items.map(i => ({ id: i.mediaId, title: i.title, cover: i.cover })), ...picked];
  return (
    <div className="mx-auto w-full max-w-[1320px] px-10 pb-20 pt-16">
      <div className="mb-11 flex items-end justify-between gap-10">
        <div>
          <h1 className="max-w-205 text-[min(68px,6vw)] font-bold leading-[0.98] tracking-[-0.035em]">Pick {WORDS[need]} you love</h1>
          <p className="mt-[18px] max-w-155 text-[18px] leading-normal text-ink/62">
            Discover and the Taste TV work from what you’ve rated. Three titles is enough to draw your first map. They go on your
            shelves as finished, with five stars.
          </p>
        </div>
        <span className="flex shrink-0 gap-3" aria-label={`${slots.length} of ${DISCOVER_AT} picked`}>
          {Array.from({ length: DISCOVER_AT }, (_, i) =>
            slots[i] ? (
              <Cover key={slots[i].id} src={slots[i].cover} alt={slots[i].title} className="h-28 w-21 rounded-[7px] motion-safe:animate-[pop_.35s_ease-out]" />
            ) : (
              <i key={i} className="h-28 w-21 rounded-[7px] border-2 border-dashed border-ink/22" />
            )
          )}
        </span>
      </div>
      {err && <p role="alert" className="mb-6 text-[14px] text-coral-soft">{err}</p>}
      <div className="grid grid-cols-6 gap-x-6 gap-y-8.5 max-[1180px]:grid-cols-4" aria-busy={saving || !shown}>
        {(shown ?? Array.from({ length: 12 }, () => null)).map((hit, i) =>
          hit ? (
            <button
              key={hit.id}
              type="button"
              aria-pressed={picked.includes(hit)}
              onClick={() => void toggle(hit)}
              className="group min-w-0 cursor-pointer text-left"
            >
              <Cover
                src={hit.cover}
                alt={hit.title}
                className={`aspect-3/4 w-full rounded-md transition-transform duration-300 motion-safe:group-hover:-translate-y-1.5 ${
                  picked.includes(hit) ? 'outline-3 outline-offset-3 outline-coral' : 'ring-1 ring-ink/13'
                }`}
              />
              <span className="mt-2.5 block truncate text-[15px] font-bold" title={hit.title}>{hit.title}</span>
              <span className="mt-0.5 block text-[13px] text-ink/62">
                {MEDIUM_NAME[hit.type]}{hit.releaseDate ? `, ${hit.releaseDate.slice(0, 4)}` : ''}
              </span>
            </button>
          ) : (
            <Skeleton key={i} variant="cover" w="100%" delay={i * 0.04} />
          )
        )}
      </div>
      <p className="mt-10 text-[15px] text-ink/62">
        Not here?{' '}
        <button type="button" onClick={() => openAdd()} className="cursor-pointer font-bold text-ink underline decoration-ink/35 underline-offset-4 hover:decoration-ink">
          Search for something else
        </button>
      </p>
    </div>
  );
}
