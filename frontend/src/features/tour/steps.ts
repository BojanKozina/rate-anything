import type { Widget } from '@/features/home/widgets/layout';

export const OPEN_TOUR = 'ra-open-tour';
export const openTour = () => window.dispatchEvent(new Event(OPEN_TOUR));

/** The welcome is for accounts made since the tour exists; everyone else finds it in Settings. */
const SINCE = Date.parse('2026-12-23T00:00:00Z');
export const isNewcomer = (u: { created_at?: string; user_metadata?: { tour?: unknown } }, shelf: number) =>
  shelf === 0 && !u.user_metadata?.tour && Date.parse(u.created_at ?? '') >= SINCE;

export type Step = {
  key: 'libs' | 'find' | 'pick' | 'map' | 'tv' | 'home' | 'move' | 'pals';
  path: string;
  /** Which of Home's tabs, for a path of /home. */
  page?: number;
  /** What is cut out of the dark, as its data-tour name; `to` stretches the hole up to a second one. */
  el: string;
  to?: string;
  title: string;
  body: string;
  /** What is in the hole can be used. */
  play?: boolean;
  dim?: number;
};

const STEPS: Step[] = [
  { key: 'libs', path: '/home', page: 1, el: 'tab-games', to: 'tab-books', play: true,
    title: 'A shelf for each', body: 'Games, movies and books each get their own page. Use one, two or all three. Right-click any cover for quick actions.' },
  { key: 'find', path: '/home', page: 1, el: 'search',
    title: 'Search brings things in', body: 'Look up anything and add it to its shelf. Pressing / opens this from anywhere.' },
  { key: 'pick', path: '/home', page: 1, el: 'love',
    title: 'Add three things you love', body: 'All one kind or a mix. The rest of the app builds on them.' },
  { key: 'map', path: '/discover?view=map', el: 'map', play: true,
    title: 'Your picks grew this map', body: 'Everything around them shares their themes. Click one you love to see all its picks.' },
  { key: 'tv', path: '/discover?view=tv', el: 'dials', play: true, dim: 0.42,
    title: 'Know the mood, not the title?', body: 'Turn the dials on Taste TV and it tunes to something that fits. Go on, try one.' },
  { key: 'home', path: '/home', page: 0, el: 'widgets',
    title: 'Home is made of widgets', body: 'They fill themselves from what you rate and finish.' },
  { key: 'move', path: '/home', page: 0, el: 'widgets',
    title: 'Put them where you want', body: 'Hold any widget, or press Edit home. Then drag it.' },
  { key: 'pals', path: '/left', el: 'left',
    title: 'Better with friends', body: 'They can leave things on your shelf with a note, and you can do the same for them.' }
];
/** Discover needs three titles rated 4 or more, so whoever has them already doesn't pick again. */
export const stepsFor = (loved: number) => (loved >= 3 ? STEPS.filter(s => s.key !== 'pick') : STEPS);

/** The next step in that direction. Widgets can't be moved in a narrow window, so that one is passed by;
 *  nothing goes back into the picking. */
export function stepTo(steps: Step[], from: number, by: 1 | -1, narrow: boolean): number {
  let i = from + by;
  if (steps[i]?.key === 'move' && narrow) i += by;
  if (by < 0 && (i < 0 || steps[i].key === 'pick')) return from;
  return i;
}

/** Home's grid, while it is on screen: the tour opens edit mode and shows an arrangement
 *  that is only drawn. The saved one is never touched, so there is nothing to put back. */
export type Stage = {
  narrow: boolean;
  editing: boolean;
  layout: Widget[] | null;
  edit: (on: boolean) => void;
  show: (demo: Demo | null) => void;
};
export type Demo = { layout: Widget[]; /** Being carried: its place is drawn dashed. */ held: Widget['kind'] | null };
export const stage: { current: Stage | null } = { current: null };
