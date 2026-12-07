import { Check } from '@/components/icons';
import { STATUS_META, STATUS_ORDER, statusLabel } from './api';
import type { MediaType, Status } from './api';

/**
 * The rows every status menu shows: a colour dot, the word this media type uses, and
 * the line explaining what it means. The shelf card and the details page each had
 * their own copy, and the copies had already drifted — one told a screen reader the
 * list was a set of radio buttons, the other called them plain items.
 *
 * The panel around them stays at the call site: the card's opens upward out of a small
 * pill, the details page's downward under a wide button, and that is a real difference.
 */
export function StatusOptions({
  value,
  type,
  onPick,
  options = STATUS_ORDER
}: {
  value: Status | null;
  type: MediaType;
  /** Closing the menu is the caller's: only it knows whether it has one. */
  onPick: (s: Status) => void;
  /** Which statuses this menu offers — a review cannot be "not started". */
  options?: Status[];
}) {
  return (
    <>
      {options.map(s => {
        const on = s === value;
        return (
          <button
            key={s}
            type="button"
            role="menuitemradio"
            // data-current is what useMenu focuses on open; aria-checked is what a
            // screen reader reads for one-of-many
            data-current={on}
            aria-checked={on}
            onClick={() => onPick(s)}
            className={`flex cursor-pointer items-start gap-2.5 rounded-control px-2.5 py-2 text-left text-meta font-semibold hover:bg-white/8 ${
              on ? 'bg-white/8' : ''
            }`}
          >
            <span className="mt-1.5 h-2 w-2 shrink-0 rounded-control" style={{ background: STATUS_META[s].dot }} />
            <span className="mr-auto">
              {statusLabel(s, type)}
              <span className="block text-micro font-normal text-ink-faint">{STATUS_META[s].help}</span>
            </span>
            {on && <Check className="mt-1 shrink-0 text-coral" />}
          </button>
        );
      })}
    </>
  );
}
