import { HugeiconsIcon } from '@hugeicons/react';
import type { Addon } from './contract';
import { ICON } from './icons';
import { Picture } from './pictures';

/** How many fit next to each other, by their shape. */
const SHOWN: Record<Addon['shape'], number> = { portrait: 5, square: 4, wide: 3 };

/** Two leaning lines of pictures, cut off by the row, like a shelf seen in passing. */
export function Wall({ addon, pictures, onOpen }: { addon: Addon; pictures: string[]; onOpen?: () => void }) {
  const top = pictures.slice(0, SHOWN[addon.shape]);
  // the second line has its own pictures when there are enough
  const below = (i: number) => pictures[top.length + i] && pictures.length >= top.length * 2 ? pictures[top.length + i] : top[(i + 2) % top.length];
  return (
    <div aria-hidden onClick={onOpen} className={`absolute inset-y-0 left-[48vw] right-0 overflow-hidden ${onOpen ? 'cursor-pointer' : ''}`}>
      {top.length > 2 ? (
        <div className="absolute -inset-y-16 left-[8vw] right-[-4vw] flex rotate-6 items-center gap-3.5">
          {top.map((src, i) => (
            <span key={src} className="min-w-0 flex-1" style={{ translate: `0 ${i % 2 ? 26 : -26}px` }}>
              <Picture addon={addon} src={src} /><Picture addon={addon} src={below(i)} className="mt-3.5" />
            </span>
          ))}
        </div>
      ) : (
        <span className="absolute inset-y-0 left-[8vw] right-0 flex items-center justify-center text-ink/45 *:size-[190px]"><HugeiconsIcon icon={ICON[addon.icon]} strokeWidth={0.8} /></span>
      )}
    </div>
  );
}
