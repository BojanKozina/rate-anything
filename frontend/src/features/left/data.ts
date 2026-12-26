/**
 * Titles friends leave on your shelf with a short note, and the ones you left for them.
 *
 * The table behind it can't be read directly: a sender must never find out that something
 * was "not for me", so `my_left` answers with only what each side may see.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { storedUserId } from '@/lib/storedUser';
import {
  FRESH_MS, STATUS, cachedLibrary, errText, fetchLibrary, libraryOwner, onLibraryChange, removeFromLibrary, restoreShelf, setShelfState, shelveMedia, statusLabel
} from '@/features/library/api';
import type { MediaType } from '@/features/library/labels';
import type { LibraryItem } from '@/features/library/api';
import { FEED_CHANGED } from '@/features/notifications/api';

export const NOTE_MAX = 100;

export type Friend = { id: string; username: string; photo: string | null; colour: string | null };
export type Left = {
  id: number;
  note: string | null;
  at: string;
  friend: Friend;
  media: { id: number; title: string; type: MediaType; year: string; cover: string | null };
  /** What the friend gave it, when their library is yours to see. */
  rating: number | null;
  /** `new` also covers a "not for me": the sender only ever sees it as waiting. */
  state: 'new' | 'kept' | 'known' | 'doing' | 'done';
};
export type Answer = 'kept' | 'known' | 'no';

/** Opens the dialog from anywhere: for one friend, about one title, or neither. */
export type LeaveAsk = { friend?: Pick<Friend, 'id' | 'username'>; media?: { id: number; title: string; type: MediaType; cover: string | null } };
export const OPEN_LEAVE = 'ra-open-leave';
export const openLeave = (ask: LeaveAsk = {}) => window.dispatchEvent(new CustomEvent<LeaveAsk>(OPEN_LEAVE, { detail: ask }));

// ------------------------------------------------------------------- what it says

export const KNOWN: Record<MediaType, string> = { game: 'Played it', movie: 'Seen it', book: 'Read it' };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export type Tone = 'mint' | 'gold' | 'dim';
/** How something you left turned out, as the friend's shelf and answer tell it. */
export function sentState({ state, rating, media }: Left): { text: string; stars?: number; tone: Tone } {
  if (state === 'done') return rating ? { text: 'Gave it', stars: rating, tone: 'mint' } : { text: 'Finished it', tone: 'mint' };
  if (state === 'doing') return { text: `${statusLabel(STATUS.inProgress, media.type)} it now`, tone: 'gold' };
  if (state === 'kept') return { text: 'On their list', tone: 'dim' };
  if (state === 'known') return { text: 'Already knows it', tone: 'mint' };
  return { text: 'Not opened yet', tone: 'dim' };
}
/** Where a title you kept stands on your own shelf. */
export function keptState(item: LibraryItem | undefined, type: MediaType): { text: string; stars?: number; tone: Tone } {
  if (item?.status === STATUS.finished) return item.rating ? { text: 'You gave it', stars: item.rating, tone: 'mint' } : { text: 'Finished', tone: 'mint' };
  if (item?.status === STATUS.inProgress) return { text: `${statusLabel(STATUS.inProgress, type)} now`, tone: 'gold' };
  if (item && item.status !== STATUS.notStarted) return { text: statusLabel(item.status, type), tone: 'dim' };
  // just kept, the shelf hasn't been read again yet; later on it means you took it off
  return { text: item ? 'On your list' : '', tone: 'dim' };
}
/** The buttons a waiting title gets. One you already finished has nothing to want. */
export function choices(z: Left, mine: LibraryItem | undefined) {
  if (mine?.status === STATUS.finished) return { done: true, yes: 'known' as Answer, label: 'I know it', long: `Tell ${z.friend.username} you know it`, no: 'Put it away' };
  const listed = mine?.status === STATUS.notStarted || mine?.status === STATUS.inProgress;
  const label = listed ? 'Keep it' : statusLabel(STATUS.notStarted, z.media.type);
  return { done: false, yes: 'kept' as Answer, label, long: label, no: 'Not for me' };
}
/** The line above the six covers. */
export function whyThese(name: string, a: { seen: boolean; likes: string[]; ideas: number[] }): string {
  if (!a.seen) return `You loved these. ${cap(name)}’s library is private, so they may know some already.`;
  if (!a.likes.length) return `${cap(name)} hasn’t rated anything yet, so go with your gut.`;
  if (!a.ideas.length) return `${cap(name)} likes ${a.likes.join(' and ').toLowerCase()}.`;
  return `You loved these and ${name} hasn’t finished them. ${cap(name)} likes ${a.likes.join(' and ').toLowerCase()}.`;
}

// ------------------------------------------------------------------- one shared copy

type Held = { who: string; at: number; inbox: Left[]; sent: Left[] };
let held: Held | null = null;
let failed = false;
let stamp = 0;
let inFlight: { who: string; run: Promise<void> } | null = null;
const watchers = new Set<() => void>();
const publish = () => {
  stamp++;
  watchers.forEach(fn => fn());
};
const subscribe = (fn: () => void) => {
  watchers.add(fn);
  const off = onLibraryChange(() => {
    stamp++;
    fn();
  });
  return () => {
    watchers.delete(fn);
    off();
  };
};

/** Goes up around every write, so a read that overlaps one is asked again instead of believed. */
let edits = 0;

async function ask(who: string): Promise<void> {
  const before = edits;
  const { data, error } = await supabase.rpc('my_left');
  if (error) throw error;
  if (before !== edits) return ask(who);
  held = { who, at: Date.now(), ...(data as { inbox: Left[]; sent: Left[] }) };
}
export function loadLeft(who: string): Promise<void> {
  if (inFlight?.who === who) return inFlight.run;
  const run = ask(who)
    .then(() => { failed = false; }, e => {
      console.error('[RateAnything] left titles failed', e);
      failed = held?.who !== who;
    })
    .then(() => {
      inFlight = null;
      publish();
    });
  inFlight = { who, run };
  return run;
}

async function answer(id: number, how: Answer | null) {
  const { error } = await supabase.rpc('answer_left', { p_id: id, p_answer: how });
  edits++;
  if (error) throw error;
}

/** What friends left you and what you left them. `inbox` is null until it is known. */
export function useLeft() {
  useSyncExternalStore(subscribe, () => stamp);
  const [who, setWho] = useState(() => (held && held.who === storedUserId() ? held.who : ''));
  useEffect(() => {
    let alive = true;
    const ask = async (force: boolean) => {
      const uid = (await supabase.auth.getSession()).data.session?.user.id;
      if (!alive || !uid) return;
      // the buttons depend on what is already on your shelf, so nothing shows before that is known
      void fetchLibrary(uid).catch(() => {}).then(() => alive && setWho(uid));
      if (force || held?.who !== uid || Date.now() - held.at > FRESH_MS) await loadLeft(uid);
    };
    const changed = () => void ask(true);
    void ask(false);
    window.addEventListener(FEED_CHANGED, changed);
    return () => {
      alive = false;
      window.removeEventListener(FEED_CHANGED, changed);
    };
  }, []);

  const mine = held && held.who === who ? held : null;
  const shelf = libraryOwner() === who ? cachedLibrary() : [];
  return {
    inbox: mine?.inbox ?? null,
    sent: mine?.sent ?? [],
    waiting: mine?.inbox.filter(z => z.state === 'new') ?? [],
    kept: mine?.inbox.filter(z => z.state !== 'new') ?? [],
    mineOf: (mediaId: number) => shelf.find(i => i.mediaId === mediaId),
    failed: failed && !mine,
    retry: () => loadLeft(who)
  };
}

export type Say = (note: { text: string; undo?: () => void } | null) => void;

/** Answers one title: off the page at once, on your list when kept, and all of it undone by Undo. */
export async function answerLeft(z: Left, how: Answer, say: Say, after: () => void = () => {}) {
  const was = held;
  if (!was) return;
  const uid = was.who;
  // Undo may take the title off again, so what was there before has to be known for certain
  if (how === 'kept' && !(await fetchLibrary(uid).then(() => true, () => false)))
    return say({ text: 'Could not save that. Try again.' });
  const item = libraryOwner() === uid ? cachedLibrary().find(i => i.mediaId === z.media.id) : undefined;
  const put = (state: Left['state'] | null) => {
    edits++;
    if (!held || held.who !== uid) return;
    held = {
      ...held,
      inbox: state === null
        ? held.inbox.filter(x => x.id !== z.id)
        : held.inbox.some(x => x.id === z.id)
          ? held.inbox.map(x => (x.id === z.id ? { ...x, state } : x))
          : [...held.inbox, { ...z, state }].sort((a, b) => b.at.localeCompare(a.at))
    };
    publish();
  };
  // a title already on the list, being played or rated only needs the answer: a new status would clear its stars
  const shelve = how === 'kept' && (!item || (!item.rating && (item.status === STATUS.shelved || item.status === STATUS.gaveUp)));
  const back = () =>
    item ? restoreShelf(uid, item) : removeFromLibrary(uid, z.media.id);

  put(how === 'kept' ? 'kept' : null);
  try {
    if (shelve) await (item ? setShelfState(uid, z.media.id, { status: STATUS.notStarted }) : shelveMedia(uid, z.media.id));
    try {
      await answer(z.id, how);
    } catch (e) {
      if (shelve) await back().catch(() => {});
      throw e;
    }
  } catch (e) {
    put('new');
    say({ text: errText(e, 'Could not save that. Try again.') });
    return;
  }
  after();
  const { username } = z.friend;
  say({
    text: how === 'kept' ? `On your list. ${username} will see it` : how === 'known' ? `Told ${username} you know it` : `Put away. We won’t tell ${username}`,
    undo: () => {
      say(null);
      put('new');
      void (async () => {
        await answer(z.id, null);
        if (shelve) await back();
        after();
      })().catch(e => {
        put(how === 'kept' ? 'kept' : null);
        say({ text: errText(e, 'Could not undo that.') });
      });
    }
  });
}

// ------------------------------------------------------------------- leaving one

export type FriendRow = Friend & { /** null: their library isn't yours to see. */ logged: boolean | null; why: 'finished' | 'left' | null };
export async function leaveFriends(media: number | null = null): Promise<FriendRow[]> {
  const { data, error } = await supabase.rpc('leave_friends', { p_media: media });
  if (error) throw error;
  return data as FriendRow[];
}

export type Ideas = { seen: boolean; skip: number[]; likes: string[]; ideas: number[] };
export async function leaveIdeas(friend: string): Promise<Ideas> {
  const { data, error } = await supabase.rpc('leave_ideas', { p_friend: friend });
  if (error) throw error;
  return (data as Ideas | null) ?? { seen: false, skip: [], likes: [], ideas: [] };
}

export async function leaveTitle(friend: string, media: number, note: string): Promise<number> {
  const { data, error } = await supabase.rpc('leave_title', { p_to: friend, p_media: media, p_note: note });
  if (error) throw error;
  edits++;
  if (held) void loadLeft(held.who);
  return data as number;
}
export async function takeBack(id: number) {
  const { error } = await supabase.rpc('take_back_title', { p_id: id });
  if (error) throw error;
  edits++;
  if (held) void loadLeft(held.who);
}

/** The friends you have, for the widget that has nothing to show from them. Null until known. */
export function useFriends(on: boolean, onFail?: (failed: boolean) => void) {
  const [list, setList] = useState<FriendRow[] | null>(null);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    const ask = () => void leaveFriends().then(r => {
      if (!alive) return;
      setList(r);
      onFail?.(false);
    }).catch(() => alive && onFail?.(true));
    ask();
    window.addEventListener('ra-friends-changed', ask);
    return () => {
      alive = false;
      window.removeEventListener('ra-friends-changed', ask);
    };
  }, [on, onFail]);
  return list;
}
