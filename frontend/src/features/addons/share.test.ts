// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ on: [] as { addon: string; name: string }[], sent: [] as string[], taken: [] as string[], down: false }));
vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'me' } } } }) },
    from: (table: string) => table === 'addon_shares'
      ? { select: () => ({ eq: async () => (db.down ? { data: null, error: new Error('offline') } : { data: db.on, error: null }) }) }
      : {
        upsert: async (rows: { item: string }[]) => { db.sent.push(...rows.map(r => r.item)); return { error: null }; },
        select: () => ({ eq: () => ({ eq: () => ({ order: () => ({ range: async () => ({ data: [{ item: 'old', at: new Date(5).toISOString() }], error: null }) }) }) }) }),
        delete: () => ({ eq: () => ({ eq: () => ({ in: async (_: string, ids: string[]) => { db.taken.push(...ids); return { error: null }; } }) }) })
      }
  }
}));
import { NOTHING, checkAddon } from './contract';
import type { Item } from './contract';
import { canShare, evenShared, readTheirs, shares, takeBackGone, tellFriends, toSent } from './share';

const cars = checkAddon({ id: 'cars', name: 'Cars', about: 'Cars', icon: 'car', statuses: ['Driven'], hosts: ['pics.example.com'] });
const item = (id: string, p: Partial<Item> = {}): Item => ({ id, title: id, subtitle: '', picture: null, url: null, facts: [], ...NOTHING, status: 0, at: 9, added: 9, ...p });

beforeEach(async () => {
  db.on = [{ addon: 'cars', name: 'Cars' }];
  db.sent = []; db.taken = []; db.down = false;
  localStorage.clear();
  await shares(true);
});

it('never sends a note, a date or a version', () => {
  const sent = JSON.stringify(toSent('cars', item('golf', { note: 'secret', day: '2026-01-02', version: { name: 'GTI', shine: null }, rating: 4.5 })));
  expect(sent).not.toMatch(/secret|2026-01-02|GTI/);
  expect(JSON.parse(sent)).toMatchObject({ rating: 9, status: 0, fav: false });
});

it('shows a friend’s picture only from a website the add-on names', () => {
  const row = { ...toSent('cars', item('golf')), rating: 9, status: 7 };
  expect(readTheirs({ ...row, picture: 'https://pics.example.com/a.jpg' }, cars).picture).toBe('https://pics.example.com/a.jpg');
  expect(readTheirs({ ...row, picture: 'https://spy.example.net/you.gif' }, cars).picture).toBeNull();
  expect(readTheirs(row, cars)).toMatchObject({ rating: 4.5, status: null });
});

it('sends what is on the shelf, and takes back what only has a note left', async () => {
  tellFriends('me', 'cars', [item('golf'), item('noted', { status: null, note: 'x' })], ['gone']);
  await vi.waitFor(() => expect(localStorage.length).toBe(0));
  expect([db.sent, db.taken]).toEqual([['golf'], ['gone', 'noted']]);
});

it('sends nothing of an add-on that isn’t switched on, or of one from a file', async () => {
  tellFriends('me', 'cards', [item('a')]);
  tellFriends('me', 'file.cars', [item('b')]);
  await evenShared('cards', [item('a')]);
  expect(db.sent).toEqual([]);
  expect(canShare('file.cars')).toBe(false);
});

it('a title taken off while offline is taken back later, unless it is on the shelf again', async () => {
  vi.setSystemTime(Date.now() + 10 * 60_000); // what is known about the switches has aged
  db.down = true;
  tellFriends('me', 'cars', [], ['gone', 'back']);
  await vi.waitFor(() => expect(localStorage.length).toBe(1));
  await expect(evenShared('cars', [])).rejects.toThrow('offline');
  db.down = false;
  await evenShared('cars', [item('back'), item('old', { at: 5 })]);
  expect([db.sent, db.taken]).toEqual([['back'], ['gone']]);
  expect(localStorage.length).toBe(0);
  vi.useRealTimers();
});

it('takes a title back although a minute-old answer said the add-on is not shared', async () => {
  db.on = [];
  await shares(true);
  db.on = [{ addon: 'cars', name: 'Cars' }]; // switched on at another computer
  tellFriends('me', 'cars', [], ['golf']);
  await vi.waitFor(() => expect(localStorage.length).toBe(0));
  expect(db.taken).toEqual(['golf']);
});

it('takes back what was removed offline without its page being opened', async () => {
  db.down = true;
  tellFriends('me', 'cars', [], ['golf']);
  await takeBackGone();
  expect(localStorage.length).toBe(1);
  db.down = false;
  await takeBackGone();
  expect([db.taken, localStorage.length]).toEqual([['golf'], 0]);
});
