import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { HugeiconsIcon } from '@hugeicons/react';
import type { IconSvgElement } from '@hugeicons/react';
import { Calendar03Icon, Layers01Icon } from '@hugeicons/core-free-icons';
import { MENU } from '@/components/controls';
import { ChevronDown } from '@/components/icons';
import { closeOnFocusOut, useMenu } from '@/components/overlay';
import { ICON } from '@/features/addons/icons';
import { installed, useStored } from '@/features/addons/store';
import { fetchConstellation } from '@/features/discover/api';
import { DISCOVER_AT } from '@/features/home/homeData';

type TopNavTab = 'home' | 'games' | 'movies' | 'books' | 'discover';

const TABS: readonly { id: TopNavTab; label: string; dot?: string; pageIdx?: number; to?: string }[] = [
  { id: 'home', label: 'Home', pageIdx: 0 },
  { id: 'games', label: 'Games', dot: 'var(--color-games)', pageIdx: 1 },
  { id: 'movies', label: 'Movies', dot: 'var(--color-movies)', pageIdx: 2 },
  { id: 'books', label: 'Books', dot: 'var(--color-books)', pageIdx: 3 },
  { id: 'discover', label: 'Discover', to: '/discover' }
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

export function useDiscoverNewCount(userId: string, lovedCount: number, onDiscover: boolean): number {
  const unlocked = lovedCount >= DISCOVER_AT;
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

export function MainTopNav({ unseenDiscover = 0 }: { unseenDiscover?: number }) {
  const navigate = useNavigate();
  const { pathname, state } = useLocation();
  const { data: addons } = useStored(installed, 'installed');
  const onHome = pathname === '/home';
  const shown = onHome ? ((state as { page?: number } | null)?.page ?? 0) : -1;

  return (
    <nav aria-label="Pages" className="flex min-w-0 items-center">
      {TABS.map(tab => {
        const current = tab.to ? pathname === tab.to : tab.pageIdx === shown;
        return (
          <button
            key={tab.id}
            type="button"
            data-tour={`tab-${tab.id}`}
            aria-current={current ? 'page' : undefined}
            onClick={() =>
              tab.to
                ? navigate(tab.to)
                : // the home keeps its tab in the history entry, so moving between tabs replaces it
                  navigate('/home', { state: { page: tab.pageIdx }, replace: onHome })
            }
            className={`flex h-10 cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-control px-3 text-body font-bold transition-colors lg:px-3.75 @max-[800px]:px-2 ${
              current ? 'bg-overlay text-white' : 'text-white/60 hover:text-white'
            }`}
          >
            {tab.dot && (
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full @max-[800px]:hidden"
                style={{ background: tab.dot }}
              />
            )}
            <span>{tab.label}</span>
            {tab.id === 'discover' && unseenDiscover > 0 && !current && (
              <span className="whitespace-nowrap rounded-[4px] bg-coral @max-[800px]:hidden px-[5px] py-[1px] text-[11px] font-extrabold text-ink-inverse tabular-nums">
                {unseenDiscover} new
              </span>
            )}
          </button>
        );
      })}
      <Drop label="Add-ons" here={pathname.startsWith('/addons')} rows={[
        ...(addons ?? []).filter(r => r.on && !r.off).map(({ addon }) => ({ to: `/addons/${addon.id}`, label: addon.name, icon: ICON[addon.icon] })),
        { to: '/addons', label: 'All add-ons' }
      ]} />
      <Drop label="More" here={MORE.some(m => m.to === pathname)} rows={MORE} />
    </nav>
  );
}

const ROW = 'flex h-9.5 cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-control px-2.5 text-left text-body font-semibold hover:bg-white/8';

type Entry = { to: string; label: string; icon?: IconSvgElement };
const MORE: Entry[] = [
  { to: '/coming-up', label: 'Coming up', icon: Calendar03Icon },
  { to: '/loose', label: 'Loose ends', icon: Layers01Icon }
];

/** A button in the bar that opens a list of pages. */
function Drop({ label, here, rows }: { label: string; here: boolean; rows: Entry[] }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const { trigger, menu, onKeyDown } = useMenu(open, () => setOpen(false));
  const go = (to: string) => {
    setOpen(false);
    if (to !== pathname) navigate(to);
  };
  return (
    <div className="relative" onBlur={closeOnFocusOut(() => open && setOpen(false))}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-current={here ? 'page' : undefined}
        onClick={() => setOpen(o => !o)}
        className={`flex h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-control px-3 text-body font-bold transition-colors @max-[800px]:px-2 ${
          here ? 'bg-overlay text-white' : 'text-white/60 hover:text-white'
        }`}
      >
        {label}
        <ChevronDown className={`transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label={label} onKeyDown={onKeyDown} className={`${MENU} left-0 top-11 min-w-48`}>
          {rows.map(r => (
            <button key={r.to} type="button" role="menuitem" data-current={pathname === r.to} onClick={() => go(r.to)} className={ROW}>
              {r.icon && <HugeiconsIcon icon={r.icon} size={18} strokeWidth={1.9} />}
              {r.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
