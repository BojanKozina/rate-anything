import { useEffect, useState } from 'react';

/** Hosts that let a page read their pixels. Both book hosts refuse, so books take
 *  the blurred copy below instead of asking and being turned down every time. */
const READABLE = /^https:\/\/(images\.igdb\.com|image\.tmdb\.org)\//;
/** The smallest version each host has: the colour of a cover does not need its detail. */
const tiny = (src: string) =>
  src.replace(/\/t_[a-z0-9_]+\//, '/t_cover_small/').replace(/\/t\/p\/w\d+\//, '/t/p/w92/');

const W = 24;
const H = 32;
const known = new Map<string, string>();

/** The most telling colour in a cover: common, but a vivid one beats a grey one. */
export function mainColour(px: ArrayLike<number>): [number, number, number] {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
    const key = ((r >> 5) << 10) | ((g >> 5) << 5) | (b >> 5);
    const at = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    buckets.set(key, { n: at.n + 1, r: at.r + r, g: at.g + g, b: at.b + b });
  }
  let best: [number, number, number] = [31, 26, 27];
  let top = 0;
  for (const { n, r, g, b } of buckets.values()) {
    const c = [r / n, g / n, b / n] as [number, number, number];
    const hi = Math.max(...c);
    const score = n * (0.25 + (hi - Math.min(...c)) / 70) * (hi < 34 ? 0.6 : 1);
    if (score > top) [top, best] = [score, c];
  }
  return best;
}

/** The same hue, dark enough for light text whatever the cover was: L stays 19–26%, where
 *  even a yellow keeps small text above 4.5:1. */
export function readable([r, g, b]: [number, number, number]): string {
  const [hi, lo] = [Math.max(r, g, b) / 255, Math.min(r, g, b) / 255];
  const d = hi - lo;
  const l = (hi + lo) / 2;
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const h = !d ? 0 : hi === x ? ((y - z) / d + 6) % 6 : hi === y ? (z - x) / d + 2 : (x - y) / d + 4;
  const s = d < 0.06 ? 0.04 : Math.min(0.5, (1.35 * d) / (1 - Math.abs(2 * l - 1)));
  return `hsl(${Math.round(h * 60)} ${Math.round(s * 100)}% ${Math.round((0.19 + 0.07 * Math.min(1, l / 0.75)) * 100)}%)`;
}

function useTint(src: string | null): string | null {
  const [, seen] = useState(0);
  useEffect(() => {
    if (!src || known.has(src) || !READABLE.test(src)) return;
    let alive = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const x = canvas.getContext('2d', { willReadFrequently: true });
      if (!x) return;
      try {
        x.drawImage(img, 0, 0, W, H);
        known.set(src, readable(mainColour(x.getImageData(0, 0, W, H).data)));
      } catch {
        return; // the host changed its mind about sharing pixels: the blur stays
      }
      if (alive) seen(n => n + 1);
    };
    img.src = tiny(src);
    return () => {
      alive = false;
    };
  }, [src]);
  return src ? known.get(src) ?? null : null;
}

/** Fills its (relative, clipped) parent with the cover's own colour. */
export function CoverTint({ src }: { src: string | null }) {
  const tint = useTint(src);
  return (
    <span aria-hidden className="absolute inset-0 overflow-hidden bg-raised" style={{ background: tint ?? undefined }}>
      {src && !tint && (
        <img src={src} alt="" className="absolute inset-0 h-full w-full scale-150 object-cover blur-[60px] brightness-[.38]" />
      )}
    </span>
  );
}
