import { useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import type { Addon } from './contract';
import { ICON } from './icons';

type Bridge = { call?: <T>(name: string, params: unknown[]) => Promise<T> };
const bridge = () => (window as Window & { saucer?: Bridge }).saucer;
/** The desktop app keeps pictures in a folder; a plain browser has nowhere to put them. */
export const keepsPictures = () => !!bridge()?.call;
export const picturesSize = () => bridge()!.call!<number>('pictures_size', []);
/** In megabytes; 0 is no limit. */
export const picturesLimit = () => bridge()!.call!<number>('pictures_limit', []);
export const setPicturesLimit = (megabytes: number) => bridge()!.call!<boolean>('pictures_set_limit', [megabytes]);
export const clearPictures = () => bridge()!.call!<boolean>('pictures_clear', []);

/** Through the app's own folder, which downloads each picture once. */
export const kept = (addon: Addon, src: string | null) =>
  src?.startsWith('https:') && keepsPictures() ? `rapic://p/${addon.id}?${encodeURIComponent(src)}` : src;

const ASPECT: Record<Addon['shape'], string> = { portrait: 'aspect-[11/16]', square: 'aspect-square', wide: 'aspect-3/2' };

/** A title's picture. Where there is none or it didn't load, `name` in big type, or else the add-on's icon. */
export function Picture({ addon, src, big, name, shape = addon.shape, className = '' }: { addon: Addon; src: string | null; big?: boolean; name?: string; shape?: Addon['shape']; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const at = kept(addon, src);
  const box = `${ASPECT[shape]} w-full rounded-control ${className}`;
  return at && failed !== at ? (
    <img src={at} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(at)} className={`block bg-raised object-cover ${box}`} />
  ) : name ? (
    <span aria-hidden className={`@container block overflow-hidden bg-raised ${box}`}>
      {/* the longest word sets the size, so none of them breaks */}
      <span className="mx-[8cqw] mt-[7cqw] line-clamp-4 pb-[0.2em] font-extrabold leading-[1.08] tracking-[-0.03em] text-ink/90 [overflow-wrap:anywhere]"
            style={{ fontSize: `clamp(11px, ${Math.min(26, 140 / Math.max(...name.split(/\s+/).map(w => w.length)))}cqw, 64px)` }}>
        {name}
      </span>
    </span>
  ) : (
    <span aria-hidden className={`flex items-center justify-center bg-raised text-ink/30 ${box}`}>
      <HugeiconsIcon icon={ICON[addon.icon]} size={big ? 84 : 44} strokeWidth={1.4} />
    </span>
  );
}
