import { Close, WindowMaximise, WindowMinimise } from '@/components/icons';

const BTN =
  'flex h-full w-11 cursor-pointer items-center justify-center text-ink-muted ' +
  'transition-colors hover:bg-white/10 hover:text-ink';

export default function TitleBar() {
  return (
    <div className="flex h-7 w-full select-none items-center backdrop-blur-lg">
      <div className="h-full w-full" data-webview-drag />

      <div className="flex h-full justify-end">
        <button data-webview-minimize aria-label="Minimise" className={BTN}>
          <WindowMinimise />
        </button>

        {/* The empty string is load-bearing. Saucer reads this one by value — "" means
            maximise on a single click, "double" on a double click — while close and
            minimise only check that the attribute is there. A bare JSX attribute is
            `true`, which React renders as "true", and Saucer matches neither. */}
        <button data-webview-maximize="" aria-label="Maximise" className={BTN}>
          <WindowMaximise />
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
