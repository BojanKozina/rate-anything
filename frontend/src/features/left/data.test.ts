import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  shelf: [] as { mediaId: number; status: string; rating: number }[],
  calls: [] as unknown[][],
  fail: false,
  inbox: [] as unknown[]
}));
vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    rpc: async (name: string, args?: { p_answer: string | null }) => {
      if (name === 'my_left') return { data: { inbox: h.inbox, sent: [] }, error: null };
      h.calls.push([name, args?.p_answer ?? null]);
      return { data: null, error: h.fail ? { message: 'no' } : null };
    }
  }
}));
vi.mock('@/features/notifications/api', () => ({ FEED_CHANGED: 'x' }));
vi.mock('@/features/library/api', async () => ({
  ...(await vi.importActual<object>('@/features/library/shelf')),
  ...(await vi.importActual<object>('@/features/library/labels')),
  FRESH_MS: 60000,
  cachedLibrary: () => h.shelf,
  libraryOwner: () => 'me',
  fetchLibrary: async () => h.shelf,
  onLibraryChange: () => () => {},
  shelveMedia: async (_u: string, id: number) => h.calls.push(['shelve', id]),
  restoreShelf: async (_u: string, was: { mediaId: number; status: string; rating: number }) => h.calls.push(['restore', was.mediaId, was.status, was.rating]),
  removeFromLibrary: async (_u: string, id: number) => h.calls.push(['remove', id]),
  setShelfState: async (_u: string, id: number, p: { status: string }) => h.calls.push(['set', id, p.status])
}));

import { answerLeft, choices, keptState, loadLeft, sentState, whyThese } from './data';
import type { Left } from './data';
import type { LibraryItem } from '@/features/library/api';

const z: Left = {
  id: 1, note: 'n', at: '2026-12-20T10:00:00Z', rating: 5, state: 'new',
  friend: { id: 'f', username: 'mara', photo: null, colour: null },
  media: { id: 7, title: 'Pentiment', type: 'game', year: '2022', cover: null }
};
const mine = (status: string, rating = 0) => ({ mediaId: 7, status, rating }) as LibraryItem;

describe('what a left title says', () => {
  it('tells the sender what happened, and nothing about a no', () => {
    expect(sentState({ ...z, state: 'new' }).text).toBe('Not opened yet');
    expect(sentState({ ...z, state: 'doing' }).text).toBe('Playing it now');
    expect(sentState({ ...z, state: 'done', rating: 4.5 })).toEqual({ text: 'Gave it', stars: 4.5, tone: 'mint' });
    expect(sentState({ ...z, state: 'done', rating: null }).text).toBe('Finished it');
  });
  it('offers nothing to want once you finished it', () => {
    expect(choices(z, undefined)).toMatchObject({ yes: 'kept', label: 'Want to play', no: 'Not for me' });
    expect(choices(z, mine('not_started')).label).toBe('Keep it');
    expect(choices(z, mine('finished', 4))).toMatchObject({ yes: 'known', no: 'Put it away', done: true });
  });
  it('follows your own shelf once kept', () => {
    expect(keptState(mine('finished', 4), 'game')).toMatchObject({ text: 'You gave it', stars: 4 });
    expect(keptState(mine('in_progress'), 'book').text).toBe('Reading now');
  });
  it('is honest about a quiet or private friend', () => {
    expect(whyThese('noor', { seen: true, likes: [], ideas: [1] })).toMatch(/gut/);
    expect(whyThese('noor', { seen: false, likes: [], ideas: [1] })).toMatch(/private/);
  });
});

describe('answering one', () => {
  beforeEach(async () => {
    h.calls = [];
    h.fail = false;
    h.shelf = [];
    h.inbox = [z];
    await loadLeft('me');
  });
  const run = async (how: 'kept' | 'known' | 'no') => {
    const notes: ({ text: string; undo?: () => void } | null)[] = [];
    await answerLeft(z, how, n => notes.push(n));
    return notes;
  };

  it('puts a kept one on the list, and Undo takes both back', async () => {
    const [note] = await run('kept');
    expect(h.calls).toEqual([['shelve', 7], ['answer_left', 'kept']]);
    note!.undo!();
    await vi.waitFor(() => expect(h.calls.slice(2)).toEqual([['answer_left', null], ['remove', 7]]));
  });
  it('never takes a title off the shelf that was there before', async () => {
    h.shelf = [mine('in_progress', 4)];
    const [note] = await run('kept');
    note!.undo!();
    await vi.waitFor(() => expect(h.calls).toEqual([['answer_left', 'kept'], ['answer_left', null]]));
    h.calls = [];
    h.shelf = [mine('gave_up', 2)];
    const [rated] = await run('kept');
    rated!.undo!();
    // a new status would have cleared its stars
    await vi.waitFor(() => expect(h.calls).toEqual([['answer_left', 'kept'], ['answer_left', null]]));
    h.calls = [];
    h.shelf = [mine('gave_up', 0)];
    const [again] = await run('kept');
    again!.undo!();
    await vi.waitFor(() => expect(h.calls).toEqual([['set', 7, 'not_started'], ['answer_left', 'kept'], ['answer_left', null], ['restore', 7, 'gave_up', 0]]));
  });
  it('leaves the shelf alone for the other two', async () => {
    await run('known');
    await run('no');
    expect(h.calls).toEqual([['answer_left', 'known'], ['answer_left', 'no']]);
  });
  it('takes the title off again when the answer did not save', async () => {
    h.fail = true;
    const [note] = await run('kept');
    expect(note).toEqual({ text: expect.any(String) });
    expect(h.calls.at(-1)).toEqual(['remove', 7]);
  });
});
