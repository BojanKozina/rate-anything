import type { Addon, Fact, Item } from './contract';

/** "a car", or "a title" for an add-on that didn't say what its titles are called. */
export const one = (a: Addon) => {
  const w = a.word?.[0] ?? 'title';
  // shortcut: goes by the letter, so "a hour" would be wrong; let the author give the article if one ever needs it
  return `${/^[aeiou]/i.test(w) ? 'an' : 'a'} ${w}`;
};
export const count = (a: Addon, n: number) => `${n} ${(a.word ?? ['title', 'titles'])[n === 1 ? 0 : 1]}`;

/** One typed in by hand has no line of its own, so its first details stand in. */
export const under = (i: Item) => i.subtitle || i.facts.slice(0, 2).map(f => f.value).join(', ');

export const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map(v => { const c = Math.min(255, v) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const DARK = 0.034;
/** The author's colour with its brightness moved to where light text reads well on it, be it yellow or nearly black. */
export function shade(color: string | null): number[] {
  const hex = color ?? '#4a4244';
  let c = [1, 3, 5].map((at, i) => parseInt(hex.slice(at, at + 2), 16) * 0.86 + [46, 36, 38][i] * 0.14);
  for (let i = 0; i < 80 && luminance(c) > DARK; i++) c = c.map((v, j) => v * 0.95 + [13, 11, 12][j] * 0.05);
  for (let i = 0; i < 80 && luminance(c) < DARK * 0.8; i++) c = c.map((v, j) => v + [3, 2.4, 2.5][j]);
  return c.map(v => Math.round(Math.min(255, v)));
}

/** Its colour light enough for a bar or a small square: the hue is all that is kept of it. */
export function tintUp(color: string | null): string {
  const [r, g, b] = shade(color).map(v => v / 255);
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  const d = max - min;
  const hue = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return `hsl(${Math.round(hue * 60)} 42% 64%)`;
}

/** Its colour from nearly black to its brightest: what moves behind the page is made of these. */
export function glow(color: string | null): string[] {
  const c = shade(color);
  const hex = (by: number) => `#${c.map(v => Math.round(Math.min(255, 13 + (v - 13) * by)).toString(16).padStart(2, '0')).join('')}`;
  return [hex(0.1), hex(0.55), hex(1), hex(1.35)];
}

/** Numbers worth showing big, and everything else. "25 (+7)" is a 25 with a small +7. */
export function figuresOf(facts: Fact[]) {
  const figures: { label: string; big: string; small: string }[] = [];
  const rest: Fact[] = [];
  for (const f of facts) {
    const m = /^([+−$€£-]?\d[\d.,/–:-]*(?: ?(?:[a-zA-Z%°"′″]{1,3}))?)(?: \((.{1,28})\))?$/.exec(f.value);
    if (m && m[1].length <= 11 && figures.length < 12) figures.push({ label: f.label, big: m[1], small: m[2] ?? '' });
    else rest.push(f);
  }
  // one or two alone look lost: they stay in the table
  return figures.length > 2 ? { figures, rest } : { figures: [], rest: facts };
}

/** "€12.40" for everything with the status the author picked, or null when nothing there has a number. */
export function totalOf({ total, statuses }: Addon, shelf: Item[]): string | null {
  if (!total) return null;
  let sum = 0;
  let sign: string | null = null;
  for (const i of shelf) {
    if (i.status !== statuses.indexOf(total.status)) continue;
    const m = /^([^\d\s]{0,3}) ?(\d[\d,]*(?:\.\d+)?)/.exec(i.facts.find(f => f.label === total.fact)?.value ?? '');
    if (!m || (sign !== null && m[1] !== sign)) continue; // euros and dollars don't add up
    sign = m[1];
    sum += Number(m[2].replace(/,/g, ''));
  }
  return sign === null ? null : sign + sum.toLocaleString('en-GB', { minimumFractionDigits: sum % 1 ? 2 : 0, maximumFractionDigits: 2 });
}

export const NO_STATUS = 'none';
export const inRoom = (i: Item, key: string) => (i.status === null ? NO_STATUS : String(i.status)) === key;

export type Room = {
  key: string;
  name: string;
  /** Everything with this status. */
  all: number;
  /** What the room itself shows: the title at the top of the page isn't repeated. */
  items: Item[];
};
/** One for each status in the author's order, and a last one for titles that have none. */
export function roomsOf(addon: Addon, shelf: Item[], lead: Item | null): Room[] {
  const rooms = addon.statuses.map((name, i) => ({ key: String(i), name }));
  if (!rooms.length || shelf.some(i => i.status === null)) rooms.push({ key: NO_STATUS, name: rooms.length ? 'No status' : 'On your shelf' });
  return rooms.map(r => {
    const mine = shelf.filter(i => inRoom(i, r.key));
    return { ...r, all: mine.length, items: mine.filter(i => i !== lead) };
  });
}

/** Whether title `at` of the `n` in a room has its words beside the picture instead of below. */
export const beside = (shape: Addon['shape'], n: number, at: number) =>
  n <= 2 || (shape === 'portrait' && (n === 3 || (n === 4 && at === 0))) || (shape === 'square' && n === 3 && at === 0);

/** The `most` most common answers on the shelf to the detail the author picked. */
export function topOf(addon: Addon, shelf: Item[], most = 3): [string, number][] {
  if (!addon.countBy) return [];
  const n = new Map<string, number>();
  for (const i of shelf) {
    const v = i.facts.find(f => f.label === addon.countBy)?.value;
    if (v) n.set(v, (n.get(v) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1]).slice(0, most);
}
