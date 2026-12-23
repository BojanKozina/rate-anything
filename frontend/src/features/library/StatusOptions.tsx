import { STATUS_META, STATUS_ORDER, statusLabel } from './api';
import type { MediaType, Status } from './api';

export const MENU_ROW =
  'flex h-9 w-full cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-control px-3 text-left text-[14px] font-bold hover:bg-ink/10';

/**
 * The rows every status menu shows. The panel around them stays at the call site: the
 * card's opens upward out of a small label, the details page's downward under a button.
 */
export function StatusOptions({
  value,
  type,
  onPick,
  options = STATUS_ORDER
}: {
  value: Status | null;
  type: MediaType;
  /** Closing the menu is the caller's, and so is asking for a date on "finished". */
  onPick: (s: Status) => void;
  /** Which statuses this menu offers — a review cannot be "not started". */
  options?: Status[];
}) {
  return options.map(s => (
    <button
      key={s}
      type="button"
      role="menuitemradio"
      // data-current is what useMenu focuses on open; aria-checked is what a screen
      // reader reads for one-of-many
      data-current={s === value}
      aria-checked={s === value}
      onClick={() => onPick(s)}
      className={`${MENU_ROW} ${s === value ? 'bg-ink/8' : ''}`}
    >
      <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: STATUS_META[s].dot }} />
      {statusLabel(s, type)}
    </button>
  ));
}
