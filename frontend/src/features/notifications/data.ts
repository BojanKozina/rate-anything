/**
 * Turning what the database knows into what the page shows.
 *
 * Nothing writes a notification anywhere. A pending request is a follows row, "they
 * accepted" is that row turning accepted, a friend's rating is their shelf, and the
 * streak comes off your own — so this file is the rules that read those into
 * sentences, and nothing here touches the network.
 */
import { STATUS, ymd } from '@/features/library/shelf';
import { logDays } from '@/features/home/widgets/stats';
import type { Logged } from '@/features/home/widgets/stats';
import type { LibraryItem } from '@/features/library/api';
import type { MediaType } from '@/features/library/labels';

export type Person = {
  id: string;
  username: string;
  avatar: string | null;
  colour: string | null;
};

export type Kind = 'request' | 'accepted' | 'rated' | 'picked' | 'streak' | 'streakEnded' | 'removed';

export type Note = {
  /** Stable name for the event, so read and dismissed survive a reload. */
  key: string;
  kind: Kind;
  tab: 'requests' | 'activity';
  at: string;
  who: Person | null;
  media: { id: number; title: string; type: MediaType; cover: string | null } | null;
  /** The bold opening of the sentence. */
  lead: string;
  /** The rest of it, already read for whole or half stars. */
  rest: string;
  /** The grey line under a request: mutual friends, taste match, when. */
  meta?: string;
  /** The outline pill under the sentence, when there is one. */
  pill?: string;
  read: boolean;
  /** A dev removed one of your reviews: why, and the line about what you can do. */
  removed?: { note: string | null; next: string; canRepost: boolean };
};

/** What the three switches cover. There is no fourth: this app has no review likes. */
export type Prefs = { requests: boolean; ratings: boolean; streak: boolean; /** Settings → Pause all notifications. */ paused: boolean };
export const ALL_ON: Prefs = { requests: true, ratings: true, streak: true, paused: false };
export const SWITCHES: [keyof Prefs, string][] = [
  ['requests', 'Friend requests'],
  ['ratings', 'Friends rating things I have'],
  ['streak', 'Streak reminders']
];

export const keyOf = {
  request: (who: string) => `req:${who}`,
  accepted: (who: string) => `acc:${who}`,
  rated: (who: string, media: number) => `rat:${who}:${media}`,
  picked: (who: string, media: number) => `pick:${who}:${media}`,
  streak: (dayKey: string) => `streak:${dayKey}`,
  streakEnded: (dayKey: string) => `streakend:${dayKey}`,
  // the time is in it: removed again after a repost is a new notice
  removed: (review: number, at: string) => `removed:${review}:${at}`
};

/** ★ 4.5 reads as "4.5", ★ 5 as "5": a trailing .0 looks like a typo. */
export const stars = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function when(iso: string, now = new Date()): string {
  const mins = Math.round((now.getTime() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  const weeks = Math.round(days / 7);
  return weeks < 5 ? `${weeks} w ago` : new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** Today · Yesterday · This week · Earlier. */
export type Bucket = 'Today' | 'Yesterday' | 'This week' | 'Earlier';

export function bucketOf(iso: string, now = new Date()): Bucket {
  const at = ymd(new Date(iso));
  const noon = (shift: number) => {
    const d = new Date(now);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - shift);
    return ymd(d);
  };
  if (at === noon(0)) return 'Today';
  if (at === noon(1)) return 'Yesterday';
  // the last seven days, not the calendar week: "this week" on a Monday is useless
  for (let back = 2; back < 7; back++) if (at === noon(back)) return 'This week';
  return 'Earlier';
}

export const BUCKETS: Bucket[] = ['Today', 'Yesterday', 'This week', 'Earlier'];

export function group(notes: readonly Note[]): { bucket: Bucket; notes: Note[] }[] {
  const now = new Date();
  return BUCKETS.map(bucket => ({ bucket, notes: notes.filter(n => bucketOf(n.at, now) === bucket) })).filter(
    g => g.notes.length
  );
}

// ------------------------------------------------------------------- the sentences

/** "3 mutual friends · 87% taste match · 2 h ago", dropping whatever is unknown. */
export function requestMeta(mutual: number, taste: number | null, at: string, now = new Date()): string {
  const bits: string[] = [];
  if (mutual) bits.push(`${mutual} mutual friend${mutual === 1 ? '' : 's'}`);
  if (taste !== null) bits.push(`${taste}% taste match`);
  bits.push(when(at, now));
  return bits.join(' · ');
}

/** What your own shelf says about a title a friend just raved about. */
export function yourSide(item: LibraryItem | undefined, theirs?: number | null): string {
  if (!item) return '';
  // "too" only when you agree; anything else reads as if you did
  if (item.rating) return ` You gave it ★ ${stars(item.rating)}${item.rating === theirs ? ' too' : ''}.`;
  if (item.status === STATUS.notStarted) return " It's on your backlog.";
  if (item.status === STATUS.inProgress) return " You're on it.";
  if (item.status === STATUS.gaveUp) return ' You gave up on it.';
  return " You've finished it.";
}

// ---------------------------------------------------------------------- the streak

/**
 * The two streak notes, worked out here rather than sent from a server.
 *
 * There is no scheduled job and no timezone on file, so this is the device's own
 * clock deciding: the nudge appears in the evening of a day you have not logged
 * anything, and the obituary appears once a run of three or more has lapsed. Both
 * are keyed by date, so answering one answers it for good.
 */
export function streakNotes(items: readonly Logged[], now = new Date()): Note[] {
  const days = logDays(items);
  const at = (shift: number) => {
    const d = new Date(now);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - shift);
    return d;
  };
  const run = (from: number) => {
    let n = 0;
    while (days.get(ymd(at(from + n)))) n++;
    return n;
  };

  const today = ymd(at(0));
  const note = (kind: Kind, key: string, lead: string, rest: string): Note => ({
    key,
    kind,
    tab: 'activity',
    at: now.toISOString(),
    who: null,
    media: null,
    lead,
    rest,
    read: false
  });

  if (days.get(today)) return [];

  // Still alive: today is simply not over. Worth a nudge once the evening is on.
  const alive = run(1);
  if (alive >= 3) {
    return now.getHours() >= 17
      ? [
          note(
            'streak',
            keyOf.streak(today),
            `${alive}-day streak.`,
            ' Log something today to keep it going.'
          )
        ]
      : [];
  }

  // Lapsed: find the last day with anything on it, and how long the run into it was.
  for (let back = 2; back <= 30; back++) {
    if (!days.get(ymd(at(back)))) continue;
    const lost = run(back);
    return lost >= 3
      ? [
          note(
            'streakEnded',
            keyOf.streakEnded(ymd(at(back))),
            `Your streak ended at ${lost} days.`,
            ' Start a new one by logging something today.'
          )
        ]
      : [];
  }
  return [];
}

// ------------------------------------------------------------------------ the count

/** What the dock badge shows: unread notes plus requests still waiting on you. */
export const badgeCount = (notes: readonly Note[]) =>
  notes.filter(n => n.kind === 'request' || !n.read).length;

export const countFor = (tab: 'all' | 'requests' | 'activity', notes: readonly Note[]) =>
  badgeCount(tab === 'all' ? notes : notes.filter(n => (tab === 'requests' ? n.tab === 'requests' : n.tab === 'activity')));

/** "…was suspended because it had spoilers without a warning." */
const BECAUSE: Record<string, string> = {
  'Spoilers without a warning': 'it had spoilers without a warning',
  'Harassment or hate': 'it was harassing or hateful',
  Spam: 'it was spam',
  'Illegal content': 'it had illegal content in it',
  Copyright: 'it broke copyright',
  'Pretending to be someone else': 'it pretended to be someone else',
  'Breaking the community guidelines': 'it broke the community guidelines'
};
export const removedBecause = (reason: string) => BECAUSE[reason] ?? `of: ${reason.toLowerCase()}`;
/** What they can do next, worded for the reason. Suspended twice, there's no next. */
export const removedNext = (reason: string, canRepost = true) =>
  !canRepost
    ? 'You already reposted it once, so this time it stays hidden. Your rating is still there.'
    : reason === 'Spoilers without a warning'
    ? 'Your rating is still there. You can post the review again with “Contains spoilers” turned on.'
    : 'Your rating is still there. You can edit the review and post it again.';
