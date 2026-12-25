import type { Addon, Shine } from './contract';
import './foil.css';

/** What lies over the picture, bottom first. `art` keeps to the picture inside the card. */
const LAYERS: Record<Shine, string[]> = {
  shimmer: ['art shimmer'],
  gilded: ['art shimmer', 'name'],
  prism: ['art prism', 'name silver'],
  rainbow: ['rainbow', 'name silver'],
  ghost: ['art pale', 'name silver'],
  gold: ['art shimmer', 'frame']
};

/**
 * A card that turns towards the mouse, with the light of its shine on it. One without a
 * shine turns too, with a plain glare, when its add-on is about cards (it says where the art is).
 */
export function Foil({ addon, picture, shine, children }: { addon: Addon; picture: string | null; shine?: Shine | null; children: React.ReactNode }) {
  if (!picture || (!shine && !addon.art)) return children;
  const [x, y, w, h] = addon.art ?? [0, 0, 100, 100];
  const style = { '--al': `${x}%`, '--at': `${y}%`, '--ar': `${100 - x - w}%`, '--ab': `${100 - y - h}%` } as React.CSSProperties;
  const layers = (shine ? LAYERS[shine] : []).filter(l => addon.art || !l.startsWith('name'));
  return (
    <span className="foil" data-shine={shine ?? 'none'} style={style}
          onPointerMove={e => {
            const box = e.currentTarget.getBoundingClientRect();
            const at = (v: number) => Math.min(1, Math.max(0, v)).toFixed(3);
            e.currentTarget.style.setProperty('--mx', at((e.clientX - box.left) / box.width));
            e.currentTarget.style.setProperty('--my', at((e.clientY - box.top) / box.height));
          }}
          onPointerLeave={e => { e.currentTarget.style.removeProperty('--mx'); e.currentTarget.style.removeProperty('--my'); }}>
      {children}
      {[...layers, 'glare'].map(l => <i key={l} aria-hidden className={l} />)}
    </span>
  );
}
