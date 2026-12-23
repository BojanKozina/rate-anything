/**
 * The Dev Console's announcement, at the top of Home until closed. Closing it
 * remembers that posting, so the next one shows again, even with the same words.
 * Only the last closed one is kept, on this device.
 */
import { useEffect, useRef, useState } from 'react';
import { Toast } from '@/features/notifications/parts';
import { useAppStatus } from '@/lib/appStatus';
import type { BannerTone } from '@/lib/appStatus';
import { markReleaseSeen, readUnseenRelease } from '@/lib/version';

const KEY = 'ra-banner-closed';
const TONE: Record<BannerTone, { bg: string; fg: string; icon: string }> = {
  info: { bg: 'rgba(91,155,255,.13)', fg: '#9CC2FF', icon: 'M12 11v6M12 7.5v.5M12 21a9 9 0 100-18 9 9 0 000 18z' },
  warning: { bg: 'rgba(245,196,81,.13)', fg: '#F5C451', icon: 'M12 3l10 18H2L12 3zM12 10v5M12 18v.5' },
  release: { bg: 'rgba(123,220,160,.12)', fg: '#7BDCA0', icon: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z' }
};

function BannerRow({
  tone,
  text,
  leaving,
  label,
  onClose,
  onDone
}: {
  tone: BannerTone;
  text: string;
  leaving: boolean;
  label: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = TONE[tone];
  return (
    <div
      role="status"
      onAnimationEnd={() => leaving && onDone()}
      className={`flex items-center gap-3 rounded-panel py-3 pl-4.5 pr-3 text-[15px] font-semibold motion-reduce:animate-none ${
        leaving ? 'animate-[bnUp_.25s_ease-in_both]' : 'animate-[bnDown_.35s_cubic-bezier(.2,.8,.2,1)_both]'
      }`}
      style={{ background: t.bg, color: t.fg }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
        <path d={t.icon} />
      </svg>
      <span className="min-w-0 flex-1 text-white">{text}</span>
      <button type="button" onClick={onClose} aria-label={label}
              className="h-8 w-8 shrink-0 cursor-pointer rounded-control text-[14px] opacity-70 hover:bg-white/8 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-white">
        ✕
      </button>
    </div>
  );
}

export function Banner() {
  const banner = useAppStatus()?.banner ?? null;
  const [closed, setClosed] = useState(() => localStorage.getItem(KEY));
  /** The banner sliding away, if any: a new one arriving mid-slide is not caught by it. */
  const [leavingMark, setLeavingMark] = useState('');
  const [toast, setToast] = useState(false);
  const [release, setRelease] = useState(() => readUnseenRelease());
  const [releaseLeaving, setReleaseLeaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  // the text alone stands in until the database sends an id
  const mark = banner ? banner.id ?? banner.text : '';

  const close = () => {
    if (!banner) return;
    localStorage.setItem(KEY, mark);
    // with reduced motion there is no slide, so no animationend to wait for
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) setClosed(mark);
    else setLeavingMark(mark);
    setToast(true);
    timer.current = setTimeout(() => setToast(false), 4000);
  };

  const closeRelease = () => {
    if (!release) return;
    markReleaseSeen(release.version);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) setRelease(null);
    else setReleaseLeaving(true);
  };

  const shown = banner && mark !== closed;
  const leaving = leavingMark !== '' && leavingMark === mark;
  return (
    <>
      {release && (
        <BannerRow
          tone="release"
          text={`Updated to ${release.version} — ${release.text}`}
          leaving={releaseLeaving}
          label="Dismiss patch notes"
          onClose={closeRelease}
          onDone={() => { setRelease(null); setReleaseLeaving(false); }}
        />
      )}
      {shown && (
        <BannerRow
          tone={banner.tone}
          text={banner.text}
          leaving={leaving}
          label="Dismiss announcement"
          onClose={close}
          onDone={() => setClosed(mark)}
        />
      )}
      {toast && <Toast text="Hidden. This one won’t come back." onClose={() => setToast(false)} />}
    </>
  );
}
