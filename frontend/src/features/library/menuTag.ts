import type { MediaType } from './labels';

/** What the right-click menu knows about a title before it asks: enough to draw its head. */
export type Tagged = {
  id: number | null;
  /** The source's id, for a title nobody saved yet: the menu saves it first. */
  ext: string | null;
  type: MediaType;
  title: string;
  cover: string | null;
  year: string | null;
};

/** Marks an element as being about one title, so right-clicking anywhere in it opens that
 *  title's menu. A spot inside no mark, or one that could mean two titles, opens nothing. */
export const titled = (t: {
  mediaId?: number | null; externalId?: string | null; type: MediaType; title: string;
  cover?: string | null; year?: string | null; releaseDate?: string | null;
}) => ({
  'data-title': JSON.stringify({
    id: t.mediaId ?? null, ext: t.externalId ?? null, type: t.type, title: t.title, cover: t.cover ?? null,
    year: t.year || t.releaseDate?.slice(0, 4) || null
  } satisfies Tagged)
});

/** Where a details page opened from in here should lead back to, as that page's own links say it. */
export const opensWith = (state: object) => ({ 'data-opens-with': JSON.stringify(state) });

/** The same for something opened over the page (search, notifications): Back returns to that page. */
export const openedHere = (): object | undefined =>
  JSON.parse(document.querySelector('[data-opens-with]')?.getAttribute('data-opens-with') ?? 'null') ?? undefined;

/** No menu in here: something is being arranged or picked. */
export const NO_MENU = { 'data-no-menu': '' };

const EDGE = 8;
/** Under the window's own title bar. */
const TOP = 36;
type Size = { w: number; h: number };

/** At the pointer, on the other side of it where it would not fit, and always inside the window.
 *  `from` is the corner at the pointer, which it grows out of. */
export function place(p: { x: number; y: number }, menu: Size, win: Size) {
  const left = p.x + menu.w > win.w - EDGE;
  const up = p.y + menu.h > win.h - EDGE;
  const fit = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
  return {
    x: fit(left ? p.x - menu.w : p.x, EDGE, win.w - menu.w - EDGE),
    y: fit(up ? p.y - menu.h : p.y, TOP, win.h - menu.h - EDGE),
    from: `${left ? '100%' : '0'} ${up ? '100%' : '0'}`
  };
}
/** All the height there is: in a low window the menu scrolls inside itself. */
export const ROOM = `calc(100% - ${TOP + EDGE}px)`;

/** Text fields keep the browser's own menu, for copy and paste. */
export const isTextField = (el: Element | null) =>
  !!el?.closest('textarea,[contenteditable]:not([contenteditable="false"]),input:not([type=checkbox],[type=radio],[type=range],[type=button],[type=submit],[type=file],[type=color])');

/** Sent after the menu changed a title, for a page that keeps its own copy of it. */
export const MENU_SAVED = 'ra-menu-saved';
export type MenuSaved = { id: number; ext: string | null; type: MediaType };
