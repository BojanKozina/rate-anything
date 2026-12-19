import { useEffect, useMemo, useRef, useState } from 'react';
import {
  bingoKey,
  cachedRemote,
  fetchBingoCard,
  fetchCanonicalThemes,
  fetchBingoPick,
  saveBingoCard
} from './data';
import type { BingoPick } from './data';
import { BacklogButton, Title, TYPE_LABEL } from './shell';
import type { WidgetProps } from './widgets';
import type { Logged } from './stats';

const BINGO_LINES: readonly number[][] = [
  [0, 1, 2, 3],
  [4, 5, 6, 7],
  [8, 9, 10, 11],
  [12, 13, 14, 15],
  [0, 4, 8, 12],
  [1, 5, 9, 13],
  [2, 6, 10, 14],
  [3, 7, 11, 15],
  [0, 5, 10, 15],
  [3, 6, 9, 12]
];

const FALLBACK_THEMES = [
  'Action & Adventure',
  'Science Fiction',
  'Mystery',
  'Drama',
  'Fantasy',
  'Thriller',
  'Comedy',
  'Horror',
  'Historical',
  'Romance',
  'Survival',
  'Cyberpunk',
  'Western',
  'Musical',
  'Documentary',
  'Post-Apocalyptic',
  'Psychological',
  'Crime & Heist',
  'Dark Fantasy',
  'Noir & Pulp'
];

const MEDIA_DOT: Record<Logged['type'], string> = {
  game: '#5B9BFF',
  movie: '#FF8A3D',
  book: '#B57BFF'
};

function currentMonthKey(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function buildMonthlyCard(
  likedThemes: string[],
  allThemes: string[],
  seedStr: string
): string[] {
  const pool = [...new Set([...allThemes, ...FALLBACK_THEMES])];
  let seed = [...seedStr].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const shuffle = (arr: string[]) => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };

  const likedSet = new Set(likedThemes);
  const chosenLiked = shuffle(likedThemes).slice(0, 8);
  const rare = shuffle(pool.filter(t => !likedSet.has(t)));
  const combined = [...chosenLiked];
  for (const t of rare) {
    if (combined.length >= 16) break;
    if (!combined.includes(t)) combined.push(t);
  }
  for (const t of pool) {
    if (combined.length >= 16) break;
    if (!combined.includes(t)) combined.push(t);
  }
  return shuffle(combined.slice(0, 16));
}

export function TasteBingo({ ctx, h }: WidgetProps) {
  const monthKey = useMemo(() => currentMonthKey(ctx.now), [ctx.now]);
  const monthName = useMemo(
    () => ctx.now.toLocaleString('en-US', { month: 'long' }),
    [ctx.now]
  );

  const [card, setCard] = useState<string[] | null>(() =>
    ctx.userId ? cachedRemote<string[]>(bingoKey(ctx.userId, monthKey)) ?? null : null
  );
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [picksByTheme, setPicksByTheme] = useState<Record<string, BingoPick | null>>({});
  const [addedIds, setAddedIds] = useState<ReadonlySet<number>>(() => new Set());
  const [backlogErr, setBacklogErr] = useState('');
  const shelving = useRef(false);

  const loggedIds = useMemo(() => new Set(ctx.items.map(i => i.mediaId)), [ctx.items]);

  // Themes from user's top-rated titles feed the "half you already like" share of a new card.
  const likedThemes = useMemo(() => {
    const counts = new Map<string, { sum: number; n: number }>();
    for (const item of ctx.items) {
      if (item.rating < 4) continue;
      for (const th of ctx.themes.get(item.mediaId) ?? []) {
        const cur = counts.get(th) ?? { sum: 0, n: 0 };
        cur.sum += item.rating;
        cur.n += 1;
        counts.set(th, cur);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1].sum / b[1].n - a[1].sum / a[1].n || b[1].n - a[1].n)
      .map(([name]) => name);
  }, [ctx.items, ctx.themes]);
  // read through a ref: a shelf edit must not redraw (or refetch) this month's card
  const likedThemesRef = useRef(likedThemes);
  likedThemesRef.current = likedThemes;

  useEffect(() => {
    if (!ctx.userId) return;
    let alive = true;
    void (async () => {
      try {
        const existing = await fetchBingoCard(ctx.userId, monthKey);
        if (!alive) return;
        if (existing) {
          setCard(existing);
          return;
        }
        const canonical = await fetchCanonicalThemes().catch(() => FALLBACK_THEMES);
        if (!alive) return;
        const created = buildMonthlyCard(
          likedThemesRef.current,
          canonical.length >= 16 ? canonical : FALLBACK_THEMES,
          `${ctx.userId}:${monthKey}`
        );
        const saved = await saveBingoCard(ctx.userId, monthKey, created);
        if (alive) setCard(saved);
      } catch {
        if (alive) setCard(buildMonthlyCard(likedThemesRef.current, FALLBACK_THEMES, `${ctx.userId}:${monthKey}`));
      }
    })();
    return () => {
      alive = false;
    };
  }, [ctx.userId, monthKey]);

  const squares = card ?? [];

  // Fill squares using items finished during the current calendar month.
  const filledMap = useMemo(() => {
    const finishedThisMonth = ctx.items
      .filter(
        i =>
          i.status === 'finished' &&
          (i.finishedAt ?? i.ratedAt ?? i.addedAt ?? '').startsWith(monthKey)
      )
      .sort((a, b) => b.rating - a.rating || (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''));

    const map = new Map<string, { title: string; type: Logged['type']; mediaId: number }>();
    for (const item of finishedThisMonth) {
      for (const th of ctx.themes.get(item.mediaId) ?? []) {
        if (!map.has(th)) {
          map.set(th, { title: item.title, type: item.type, mediaId: item.mediaId });
        }
      }
    }
    return map;
  }, [ctx.items, ctx.themes, monthKey]);

  const filled = useMemo(
    () => squares.map(th => filledMap.get(th) ?? null),
    [squares, filledMap]
  );

  const bingoLines = useMemo(
    () => BINGO_LINES.filter(line => line.every(idx => filled[idx] != null)),
    [filled]
  );
  const inBingo = useMemo(() => new Set(bingoLines.flat()), [bingoLines]);
  const filledCount = filled.filter(Boolean).length;

  const selectedTheme = selectedIdx != null ? squares[selectedIdx] : null;
  const selectedFill = selectedIdx != null ? filled[selectedIdx] : null;
  const selectedPick = selectedTheme && !selectedFill ? picksByTheme[selectedTheme] : undefined;

  useEffect(() => {
    if (!selectedTheme || selectedFill || selectedTheme in picksByTheme) return;
    let alive = true;
    void fetchBingoPick(selectedTheme, loggedIds)
      .then(pick => {
        if (alive) setPicksByTheme(prev => ({ ...prev, [selectedTheme]: pick }));
      })
      .catch(() => {
        if (alive) setPicksByTheme(prev => ({ ...prev, [selectedTheme]: null }));
      });
    return () => {
      alive = false;
    };
  }, [selectedTheme, selectedFill, picksByTheme, loggedIds]);

  useEffect(() => setBacklogErr(''), [selectedIdx]);

  const toggleBacklog = async (pick: BingoPick) => {
    // already on a shelf before this widget touched it: not ours to take off
    if (shelving.current || (loggedIds.has(pick.mediaId) && !addedIds.has(pick.mediaId))) return;
    shelving.current = true;
    setBacklogErr('');
    const nextOn = !addedIds.has(pick.mediaId);
    setAddedIds(prev => {
      const copy = new Set(prev);
      if (nextOn) copy.add(pick.mediaId);
      else copy.delete(pick.mediaId);
      return copy;
    });
    await ctx.shelve(pick.mediaId, nextOn).catch(() => {
      setAddedIds(prev => {
        const copy = new Set(prev);
        if (nextOn) copy.delete(pick.mediaId);
        else copy.add(pick.mediaId);
        return copy;
      });
      setBacklogErr('Could not update your backlog. Try again.');
    });
    shelving.current = false;
  };

  return (
    <div className="relative flex h-full flex-col gap-3 px-5.5 py-5">
      <div className="flex items-center gap-2.5">
        <Title>{`Taste bingo · ${monthName}`}</Title>
        {bingoLines.length > 0 && (
          <span className="ml-auto shrink-0 text-[11px] font-bold text-white/70">{`Bingo ×${bingoLines.length}`}</span>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2.5">
        <div role="group" aria-label="Bingo card" className="bingo-frame min-h-0 flex-1">
          {card === null && Array.from({ length: 16 }, (_, idx) => (
            <span key={idx} aria-hidden className="bingo-cell sk" style={{ animationDelay: `${idx * 0.02}s` }} />
          ))}
          {squares.map((theme, idx) => {
            const done = filled[idx];
            const isBingo = inBingo.has(idx);
            const isSelected = selectedIdx === idx;
            return (
              <button
                key={`${theme}-${idx}`}
                type="button"
                aria-pressed={isSelected}
                data-filled={done ? 'true' : 'false'}
                data-bingo={isBingo ? 'true' : 'false'}
                aria-label={done ? `${theme}: filled by ${done.title}` : `${theme}: empty. Click for a pick`}
                onClick={() => setSelectedIdx(cur => (cur === idx ? null : idx))}
                className="no-drag bingo-cell cursor-pointer focus-visible:outline-2 focus-visible:outline-coral"
              >
                <span className="line-clamp-2 w-full text-[11.5px] font-bold leading-[1.2]">{theme}</span>
                {done ? (
                  <span className="flex w-full items-center gap-1.5">
                    <i aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: MEDIA_DOT[done.type] }} />
                    <span className="truncate text-[10px] font-medium text-white/45">
                      {h >= 3 ? done.title : done.type === 'movie' ? 'Film' : TYPE_LABEL[done.type]}
                    </span>
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex min-h-7 items-center justify-between gap-2.5 text-[12px] text-white/70">
          {selectedTheme && selectedFill ? (
            <span className="min-w-0 truncate">
              {selectedTheme}: <strong className="text-white">{selectedFill.title}</strong>
            </span>
          ) : selectedTheme ? (
            <>
              <span className="min-w-0 truncate">
                {selectedPick === undefined ? (
                  `${selectedTheme}: finding a pick…`
                ) : selectedPick ? (
                  <>
                    Try <strong className="text-white">{selectedPick.title}</strong> for {selectedTheme}
                  </>
                ) : (
                  `${selectedTheme}: finish any match.`
                )}
              </span>
              {backlogErr && <span role="alert" className="shrink-0 text-coral-soft">{backlogErr}</span>}
              {selectedPick && (
                <BacklogButton
                  on={addedIds.has(selectedPick.mediaId) || loggedIds.has(selectedPick.mediaId)}
                  onToggle={() => void toggleBacklog(selectedPick)}
                />
              )}
            </>
          ) : (
            <span className="min-w-0 truncate">
              {filledCount === 0
                ? 'Finish anything this month to fill your first square.'
                : 'Click any square to inspect or get a recommendation.'}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
