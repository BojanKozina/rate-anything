// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

const { rows, setInstalled, switchOff } = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], setInstalled: vi.fn(), switchOff: vi.fn() }));
vi.mock('./store', () => ({ installed: async () => rows, setInstalled, switchOff }));
import { fromFiles, parse, refresh, showcaseOf } from './registry';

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

it('finds the add-on among the other files of its folder', async () => {
  const as = (name: string, text: string) => new File([text], name);
  const got = await fromFiles([as('package.json', '{}'), as('test.js', 'no'), as('addon.js', 'yes'), as('addon.json', JSON.stringify(file('mine')))]);
  expect([got.addon.id, got.code, got.badge]).toEqual(['file.mine', 'yes', 'link']);
  await expect(fromFiles([as('readme.js', '')])).rejects.toThrow('no addon.json');

  const shown = { ...file('mine'), showcase: ['pictures/a.webp', 'https://a.com/b.png', 'c.png'] };
  const own = await fromFiles([as('addon.json', JSON.stringify(shown)), as('addon.js', ''), new File(['x'], 'a.webp', { type: 'image/webp' })]);
  // the one that wasn’t among the files is left out
  expect(showcaseOf(own)).toEqual(['data:image/webp;base64,eA==', 'https://a.com/b.png']);
  expect(showcaseOf({ ...own, base: 'https://x.com/me/' })).toEqual(['https://x.com/me/pictures/a.webp', 'https://a.com/b.png', 'https://x.com/me/c.png']);
  await expect(fromFiles([as('addon.json', JSON.stringify({ ...shown, showcase: ['../../a.webp'] })), as('addon.js', '')])).rejects.toThrow('showcase');
});
