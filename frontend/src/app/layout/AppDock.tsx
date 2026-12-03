import type { CSSProperties } from 'react';
import Dock from '@/components/Dock';
import { HugeiconsIcon } from '@hugeicons/react';
import { Home01Icon, UserIcon, Notification01Icon, Store01Icon, PlusSignIcon } from '@hugeicons/core-free-icons';

const glyph = (icon: typeof Home01Icon) => <HugeiconsIcon icon={icon} size="1em" strokeWidth={1.8} />;

const glassStyle = {
  '--dock-panel': 'rgba(255, 255, 255, 0.08)',
  '--dock-panel-edge': 'rgba(255, 255, 255, 0.15)',
  '--dock-panel-highlight': 'rgba(255, 255, 255, 0.2)',
  '--dock-dot': 'var(--color-coral)',
} as CSSProperties;

type Props = { onHome: () => void; onAdd: () => void; addOpen: boolean };

export default function AppDock({ onHome, onAdd, addOpen }: Props) {
  // dimmed and inert: these three have no screen behind them yet, and a dock item
  // that silently does nothing reads as broken
  const soon = { className: 'opacity-35', onClick: undefined };
  const items = [
    { icon: glyph(Home01Icon), label: 'Home', onClick: onHome },
    { icon: glyph(UserIcon), label: 'Profile (not built yet)', ...soon },
    {
      label: 'Add',
      onClick: onAdd,
      // the + rises out of the dock and rotates into an × while the sheet is open
      icon: (
        <span
          className="flex h-11 w-11 -translate-y-2 items-center justify-center rounded-panel bg-coral text-ink-inverse shadow-[0_8px_20px_rgba(255,113,113,.4),inset_0_1px_0_rgba(255,255,255,.35)] transition-all duration-200 hover:bg-coral-hover motion-safe:hover:-translate-y-3"
        >
          <span className="transition-transform duration-200" style={{ rotate: addOpen ? '45deg' : '0deg' }}>
            <HugeiconsIcon icon={PlusSignIcon} size={24} strokeWidth={2.6} />
          </span>
        </span>
      ),
    },
    { icon: glyph(Notification01Icon), label: 'Notifications (not built yet)', ...soon },
    { icon: glyph(Store01Icon), label: 'Marketplace (not built yet)', ...soon },
  ];

  return (
    <Dock items={items} baseItemSize={40} magnification={62} panelHeight={58} gap={11} roundness={0.35} tiles={false} style={glassStyle} />
  );
}
