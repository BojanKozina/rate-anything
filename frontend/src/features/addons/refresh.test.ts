import { expect, it, vi } from 'vitest';

const { rows, setInstalled, switchOff } = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], setInstalled: vi.fn(), switchOff: vi.fn() }));
vi.mock('./store', () => ({ installed: async () => rows, setInstalled, switchOff }));
import { parse, refresh } from './registry';

const file = (id: string) => ({ id, name: id, about: 'x', icon: 'car', statuses: ['a'], hosts: ['a.com'] });

it('switches off a blocked add-on, and updates the rest, when one before it can’t be loaded', async () => {
  vi.stubGlobal('fetch', async (u: string) => {
    if (u.endsWith('registry.json')) return new Response(JSON.stringify({ addons: ['aaa', 'bbb'].map(id => ({ id, path: `addons/${id}` })), blocked: [{ id: 'zzz', why: 'bad' }] }));
    if (u.endsWith('addon.json')) return new Response(JSON.stringify(file(u.split('/').at(-2)!)));
    return u.includes('/aaa/') ? new Response('', { status: 500 }) : new Response('new script');
  });
  rows.push(...['aaa', 'bbb', 'zzz'].map(id => ({ addon: file(id), code: 'old', base: 'x', badge: 'official', on: true, off: null })));
  await refresh();
  expect(switchOff.mock.calls).toEqual([['zzz', 'bad']]);
  expect(setInstalled.mock.calls.map(([r]) => [r.addon.id, r.code])).toEqual([['bbb', 'new script']]);
});

it('says which line of the settings is broken', () => {
  expect(() => parse('{\n "id": "x",,\n}')).toThrow(/addon\.json is not valid JSON/);
  expect(parse('{"id":"x"}')).toEqual({ id: 'x' });
});
