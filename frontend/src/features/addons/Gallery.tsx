import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Close } from '@/components/icons';
import { useDialog } from '@/components/overlay';
import { HEAD } from '@/features/media/parts';
import type { Addon, Page } from './contract';
import { Foil } from './Foil';
import { Picture, kept } from './pictures';

const ROUND = 'flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full border border-ink/24 bg-ground/60 transition-colors hover:border-ink/60 hover:bg-ground';
/** Beside each other in the row, by shape. */
const IN_ROW: Record<Addon['shape'], string> = { portrait: 'auto-cols-[calc((100%-84px)/7)]', square: 'auto-cols-[calc((100%-70px)/6)]', wide: 'auto-cols-[calc((100%-42px)/4)]' };

export function Gallery({ addon, list }: { addon: Addon; list: Page['gallery'] }) {
  const [at, setAt] = useState<number | null>(null);
  return (
    <section>
      <h2 className={`${HEAD} mb-3.5`}>Pictures <span className="text-ink/62">{list.length}</span></h2>
      <div className={`-mx-1 grid grid-flow-col gap-3.5 overflow-x-auto p-1 pt-2 [scrollbar-width:thin] ${IN_ROW[addon.shape]}`}>
        {list.map((g, i) => (
          <button key={i} type="button" aria-label={g.caption || `Picture ${i + 1}`} onClick={() => setAt(i)} className="cursor-pointer rounded-control transition-transform duration-200 motion-safe:hover:-translate-y-1">
            <Foil addon={addon} picture={g.picture}><Picture addon={addon} src={g.picture} /></Foil>
          </button>
        ))}
      </div>
      {at !== null && <Large addon={addon} list={list} at={at} go={setAt} onClose={() => setAt(null)} />}
    </section>
  );
}

/** One picture on the whole window, lit by its own colours, with the others in a strip below. */
function Large({ addon, list, at, go, onClose }: { addon: Addon; list: Page['gallery']; at: number; go: (i: number) => void; onClose: () => void }) {
  const panel = useDialog(true, onClose);
  const strip = useRef<HTMLDivElement>(null);
  const many = list.length > 1;
  const step = (by: number) => go((at + by + list.length) % list.length);
  const { picture, caption } = list[at];
  const src = kept(addon, picture)!;
  useEffect(() => {
    // not scrollIntoView: that also moves the window, which the glow makes wider than the screen
    const box = strip.current, one = box?.children[at] as HTMLElement | undefined;
    if (box && one) box.scrollLeft = one.offsetLeft - (box.clientWidth - one.offsetWidth) / 2;
  }, [at]);

  return createPortal(
    <div ref={panel} role="dialog" aria-modal="true" aria-label="Pictures" tabIndex={-1} onKeyDown={e => { if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); }}
         className="fixed inset-x-0 bottom-0 top-7 z-70 flex flex-col overflow-clip bg-ground text-ink outline-none! motion-safe:animate-[stFade_.18s_ease-out]">
      <img key={`glow-${at}`} aria-hidden src={src} alt="" referrerPolicy="no-referrer" className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-40 blur-[70px] brightness-[.55] motion-safe:animate-[galleryGlow_.5s_ease-out]" />
      <header className="relative flex shrink-0 items-center justify-between gap-6 px-7 pt-5">
        <p className="min-w-0 text-[16px] font-bold">
          <span className="line-clamp-2 [overflow-wrap:anywhere]">{caption || `Picture ${at + 1}`}</span>
          {many && <span className="mt-0.5 block text-[14px] font-normal tabular-nums text-ink/72">{at + 1} of {list.length}</span>}
        </p>
        <button type="button" aria-label="Close" onClick={onClose} className={ROUND}><Close size={18} /></button>
      </header>
      {/* a click beside the picture closes it */}
      <div onClick={e => { if (e.target === e.currentTarget) onClose(); }} className="relative flex min-h-0 flex-1 items-center [container-type:size] justify-between gap-5 px-7 py-4">
        {many ? <button type="button" aria-label="Previous picture" onClick={() => step(-1)} className={ROUND}><ChevronLeft size={22} /></button> : <i />}
        <Foil key={at} addon={addon} picture={picture}><img src={src} alt={caption} referrerPolicy="no-referrer" className="block max-h-[100cqh] max-w-[calc(100cqw-140px)] rounded-control object-contain shadow-panel motion-safe:animate-[galleryIn_.28s_cubic-bezier(.2,.8,.2,1)]" /></Foil>
        {many ? <button type="button" aria-label="Next picture" onClick={() => step(1)} className={ROUND}><ChevronRight size={22} /></button> : <i />}
      </div>
      {many && (
        <div ref={strip} className="relative mx-auto flex max-w-full shrink-0 gap-2.5 overflow-x-auto px-7 pb-5 pt-1.5 [scrollbar-width:none]!">
          {list.map((g, i) => (
            <button key={i} type="button" aria-label={g.caption || `Picture ${i + 1}`} aria-current={i === at} onClick={() => go(i)}
                    className={`shrink-0 cursor-pointer rounded-control opacity-55 transition-opacity hover:opacity-100 aria-current:opacity-100 aria-current:ring-2 aria-current:ring-ink ${addon.shape === 'wide' ? 'w-24' : addon.shape === 'square' ? 'w-16' : 'w-12'}`}>
              <Picture addon={addon} src={g.picture} />
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body
  );
}
