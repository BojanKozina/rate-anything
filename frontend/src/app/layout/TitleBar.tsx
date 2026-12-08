import { useEffect, useState } from 'react';
import { Close, WindowMaximise, WindowMinimise, WindowRestore } from '@/components/icons';

/** Injected by the Saucer shell. Absent under `vite dev` in a plain browser, where
 *  there is no native window to maximise. */
declare global {
  interface Window {
    saucer?: { maximized: () => Promise<boolean> };
  }
}

const BTN =
  'flex h-full w-11 cursor-pointer items-center justify-center text-ink-muted ' +
  'transition-colors hover:bg-white/10 hover:text-ink';

/** Maximising and restoring always resize the webview, so one resize listener catches
 *  both — including the ones we do not start, like Win+Up or the snap layouts. */
function useMaximised() {
  const [max, setMax] = useState(false);

  useEffect(() => {
    const read = () => void window.saucer?.maximized().then(setMax).catch(() => {});
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);

  return max;
}

export default function TitleBar() {
  const max = useMaximised();

  return (
    <div className="flex h-7 w-full select-none items-center backdrop-blur-lg">
      {/* "double" rather than "" so a single click still drags: saucer tests the
          maximise attribute before the drag one, but only acts on it at detail === 2,
          so the single click falls through to the drag below. */}
      <div className="h-full w-full" data-webview-drag data-webview-maximize="double" />

      <div className="flex h-full justify-end">
        <button data-webview-minimize aria-label="Minimise" className={BTN}>
          <WindowMinimise />
        </button>

        {/* The empty string is load-bearing. Saucer reads this one by value — "" means
            maximise on a single click, "double" on a double click — while close and
            minimise only check that the attribute is there. A bare JSX attribute is
            `true`, which React renders as "true", and Saucer matches neither. */}
        <button
          data-webview-maximize=""
          aria-label={max ? 'Restore down' : 'Maximise'}
          className={BTN}
        >
          {max ? <WindowRestore /> : <WindowMaximise />}
        </button>

        {/* the one control whose hover is destructive, so it is the one that reddens */}
        <button
          data-webview-close
          aria-label="Close"
          className={`${BTN} hover:bg-coral hover:text-ink-inverse`}
        >
          <Close size={12} />
        </button>
      </div>
    </div>
  );
}
