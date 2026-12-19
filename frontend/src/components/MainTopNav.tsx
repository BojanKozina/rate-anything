import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { fetchConstellation } from '@/features/discover/api';
import { DISCOVER_AT } from '@/features/home/homeData';

export type TopNavTab = 'home' | 'games' | 'movies' | 'books' | 'discover';

const TABS: readonly { id: TopNavTab; label: string; dot?: string; pageIdx?: number }[] = [
  { id: 'home', label: 'Home', pageIdx: 0 },
  { id: 'games', label: 'Games', dot: 'var(--color-games)', pageIdx: 1 },
  { id: 'movies', label: 'Movies', dot: 'var(--color-movies)', pageIdx: 2 },
  { id: 'books', label: 'Books', dot: 'var(--color-books)', pageIdx: 3 },
  { id: 'discover', label: 'Discover' }
];

const seenKey = (userId: string) => `ra:discover:seen:${userId}`;

function readSeenIds(userId: string): Set<number> {
  if (!userId) return new Set();
  try {
    const raw = localStorage.getItem(seenKey(userId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(Number).filter(Number.isFinite)) : new Set();
  } catch {
    return new Set();
  }
}

export function markDiscoverSeen(userId: string, pickIds: readonly number[]) {
  if (!userId || pickIds.length === 0) return;
  try {
    const next = readSeenIds(userId);
    for (const id of pickIds) {
      if (Number.isFinite(id)) next.add(id);
    }
    localStorage.setItem(seenKey(userId), JSON.stringify([...next].slice(-200)));
    window.dispatchEvent(new Event('ra-discover-seen'));
  } catch {
    // Ignore storage quota failures.
  }
}

export function useDiscoverNewCount(userId: string, itemCount: number, onDiscover: boolean): number {
  const unlocked = itemCount >= DISCOVER_AT;
  const [unseen, setUnseen] = useState(0);

  useEffect(() => {
    if (onDiscover || !userId || !unlocked) {
      setUnseen(0);
      return;
    }
    let alive = true;
    const refresh = () => {
      void fetchConstellation('all', 6, 2)
        .then(picks => {
          if (!alive) return;
          const seen = readSeenIds(userId);
          setUnseen(picks.filter(p => !seen.has(p.pickId)).length);
        })
        .catch(() => {
          if (alive) setUnseen(0);
        });
    };
    refresh();
    window.addEventListener('ra-discover-seen', refresh);
    return () => {
      alive = false;
      window.removeEventListener('ra-discover-seen', refresh);
    };
  }, [userId, unlocked, onDiscover]);

  return onDiscover ? 0 : unseen;
}

export function MainTopNav({
  active,
  unseenDiscover = 0,
  onSelectHomeTab,
  className = ''
}: {
  active: TopNavTab;
  unseenDiscover?: number;
  onSelectHomeTab?: (pageIdx: number) => void;
  className?: string;
}) {
  const navigate = useNavigate();

  const handleClick = (tab: (typeof TABS)[number]) => {
    if (tab.id === 'discover') {
      navigate('/discover');
      return;
    }
    const idx = tab.pageIdx ?? 0;
    if (onSelectHomeTab) {
      onSelectHomeTab(idx);
    } else {
      navigate('/home', { state: { page: idx } });
    }
  };

  return (
    <nav aria-label="Pages" className={`flex items-center justify-center gap-1 ${className}`}>
      {TABS.map(tab => {
        const current = active === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            aria-current={current ? 'page' : undefined}
            onClick={() => handleClick(tab)}
            className={`flex h-8 cursor-pointer items-center gap-[7px] rounded-[7px] px-3.5 text-[13.5px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral ${
              current ? 'bg-[#1F191B] text-white' : 'text-white/60 hover:text-white'
            }`}
          >
            {tab.dot && (
              <span
                aria-hidden="true"
                className="h-[7px] w-[7px] shrink-0 rounded-full"
                style={{ background: tab.dot }}
              />
            )}
            <span>{tab.label}</span>
            {tab.id === 'discover' && unseenDiscover > 0 && active !== 'discover' && (
              <span className="rounded-[4px] bg-coral px-[5px] py-[1px] text-[10.5px] font-extrabold text-[#1A1012] tabular-nums">
                {unseenDiscover} new
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
