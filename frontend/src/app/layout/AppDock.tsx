import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useLocation } from 'react-router';
import Dock from '@/components/Dock';
import LiquidAdd from './LiquidAdd';
import { HugeiconsIcon } from '@hugeicons/react';
import { Home01Icon, UserIcon, Notification01Icon, Store01Icon, PlusSignIcon } from '@hugeicons/core-free-icons';

const NotificationsPanel = lazy(() => import('@/features/notifications/NotificationsPage'));

const glyph = (icon: typeof Home01Icon) => <HugeiconsIcon icon={icon} size="1em" strokeWidth={1.8} />;

const glassStyle = {
  '--dock-panel': 'rgba(255, 255, 255, 0.08)',
  '--dock-panel-edge': 'rgba(255, 255, 255, 0.15)',
  '--dock-panel-highlight': 'rgba(255, 255, 255, 0.2)',
  '--dock-dot': 'var(--color-coral)',
} as CSSProperties;

type Props = {
  onHome: () => void;
  onProfile: () => void;
  /** Unread notices plus requests still waiting. Hidden at zero. */
  notifications?: number;
  /** Which screen we are on, so the dock can light its own entry. */
  here?: 'home' | 'profile';
};

export default function AppDock({ onHome, onProfile, notifications = 0, here }: Props) {
  const plus = useRef<HTMLSpanElement>(null);
  const toggle = useRef<(() => void) | null>(null);
  const [phase, setPhase] = useState<'closed' | 'open' | 'search'>('closed');
  const [covered, setCovered] = useState(false);
  // the bell opens a panel over this screen; /notifications lands here with it open
  const landed = !!(useLocation().state as { notes?: boolean } | null)?.notes;
  const [notes, setNotes] = useState(landed);
  // read once: left in the history entry, a reload of this screen would reopen it
  useEffect(() => {
    const h = window.history.state as { usr?: { notes?: boolean } } | null;
    if (!landed || !h?.usr?.notes) return;
    const { notes: _, ...usr } = h.usr;
    window.history.replaceState({ ...h, usr }, '');
  }, [landed]);
  // dimmed and inert: these two have no screen behind them yet, and a dock item
  // that silently does nothing reads as broken
  const soon = { className: 'opacity-35', onClick: undefined };
  const items = [
    { icon: glyph(Home01Icon), label: 'Home', onClick: onHome, active: here === 'home' },
    { icon: glyph(UserIcon), label: 'Profile', onClick: onProfile, active: here === 'profile' },
    {
      label: 'Add something',
      onClick: () => toggle.current?.(),
      // flat coral slot; while the picker is up, LiquidAdd draws the + in its place
      icon: (
        <span
          ref={plus}
          className="flex h-10 w-12 items-center justify-center rounded-xl bg-coral text-ink-inverse transition-colors hover:bg-coral-hover"
          style={{ opacity: covered ? 0 : 1 }}
        >
          <HugeiconsIcon icon={PlusSignIcon} size={22} strokeWidth={2.6} />
        </span>
      ),
    },
    {
      // the count rides in the label too: the dock's tooltip is also its accessible name
      label: notifications ? `Notifications, ${notifications} unread` : 'Notifications',
      onClick: () => setNotes(o => !o),
      active: notes,
      icon: (
        <span className="relative flex items-center justify-center">
          {glyph(Notification01Icon)}
          {notifications > 0 && (
            <span className="absolute -right-2.5 -top-2 flex h-4.25 min-w-4.25 items-center justify-center rounded-full border-2 border-[#0B0909] bg-coral px-1 text-[10px] font-extrabold leading-none text-[#1A0B0B] [font-variant-numeric:tabular-nums]">
              {notifications > 99 ? '99+' : notifications}
            </span>
          )}
        </span>
      )
    },
    { icon: glyph(Store01Icon), label: 'Marketplace (not built yet)', ...soon },
  ];

  return (
    <>
      <div
        className="transition-opacity duration-180"
        style={{
          opacity: phase === 'search' ? 0 : 1,
          transitionDelay: phase === 'search' ? '.14s' : '.32s',
          pointerEvents: phase === 'search' ? 'none' : undefined
        }}
      >
      <Dock items={items} baseItemSize={40} magnification={62} panelHeight={58} gap={11} roundness={0.35} tiles={false} style={glassStyle} />
      </div>
      <LiquidAdd anchor={() => plus.current} toggle={toggle} onPhase={setPhase} onCovered={setCovered} />
      {notes && (
        <Suspense fallback={null}>
          <NotificationsPanel onClose={() => setNotes(false)} />
        </Suspense>
      )}
    </>
  );
}
