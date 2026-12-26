import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/supabaseClient', () => ({ supabase: {} }));
import { compare } from './backup';
import { checkAddon, checkItem, cleanHits, cleanPage, fromFile, newerOf, toFile, worthSaving, NOTHING } from './contract';
import type { Item } from './contract';
import { fromFiles, parseLink, readEntry } from './registry';
import { policy } from './runner';

const file = { id: 'cars', name: 'Cars', about: 'Models.', icon: 'car', statuses: ['Dream car', 'Driven'], hosts: ['api.example.com'], manual: true, fields: ['Year'] };
const cars = checkAddon(file);
const item = (p: Partial<Item> = {}): Item => ({ id: '1', title: 'Golf', subtitle: '', picture: null, url: null, facts: [], ...NOTHING, rating: 4.5, at: 1000, added: 1000, ...p });

describe('an add-on file', () => {
  it.each([
    ['a bad id', { id: 'Cars!' }], ['one the app has', { id: 'games' }], ['a long name', { name: 'x'.repeat(25) }],
    ['no icon', { icon: undefined }], ['six statuses', { statuses: [...'abcdef'] }], ['the same status twice', { statuses: ['a', 'a'] }],
    ['a host with a path', { hosts: ['example.com/x'] }], ['every host', { hosts: ['*'] }], ['a host that adds a rule', { hosts: ["example.com; script-src 'unsafe-inline'"] }],
    ['this computer', { hosts: ['localhost'] }], ['a number for a host', { hosts: ['127.0.0.1'] }],
    ['a bad colour', { color: 'red;x' }], ['a colour in a list', { color: ['#5b9bff'] }], ['nothing to do', { hosts: [], manual: false }]
  ])('is refused with %s', (_, wrong) => {
    expect(() => checkAddon({ ...file, ...wrong })).toThrow();
  });
  it('skips what only a newer app knows, but tells its author', () => {
    for (const later of [{ sound: 'x' }, { icon: 'rocket' }, { shape: 'round' }, { backdrop: 'snow' }, { groups: [{ name: 'Fiat', badge: 1 }] }]) {
      expect(checkAddon({ ...file, ...later })).toMatchObject({ id: 'cars' });
      expect(() => checkAddon({ ...file, ...later }, true)).toThrow();
    }
    expect(checkAddon({ ...file, icon: 'rocket', sound: 'x' })).toEqual({ ...cars, icon: 'puzzle' });
  });
  it('takes an email address or a link as the contact, and nothing else', () => {
    for (const contact of ['me@example.com', 'https://example.com/me']) expect(checkAddon({ ...file, contact }, true).contact).toBe(contact);
    for (const contact of ['javascript:alert(1)', 'me@example.com?bcc=you@example.com', 'mailto:me@example.com', 'me@example.com,you@example.com', 7]) {
      expect(checkAddon({ ...file, contact }).contact).toBeNull();
      expect(() => checkAddon({ ...file, contact }, true)).toThrow();
    }
  });
  it('fills in what was left out', () => {
    expect(checkAddon({ id: 'board-games', name: 'Board games', about: 'x', icon: 'dice', manual: true })).toMatchObject({ hosts: [], statuses: [], shape: 'square', color: null });
  });
});

describe('what an add-on sends', () => {
  it('keeps good results and drops the rest', () => {
    const hits = cleanHits([
      { id: 7, title: ' Golf\n GTI ', picture: 'https://api.example.com/a.jpg' }, { id: 7, title: 'Twice' }, { id: 'own:1', title: 'Posing as typed in' },
      { id: 'a b', title: 'Bad id' }, { id: '8' }, null, { id: '9', title: 'x', picture: 'https://evil.example/?q=what-they-searched' }
    ], cars);
    expect(hits.map(h => [h.id, h.title, h.picture])).toEqual([['7', 'Golf GTI', 'https://api.example.com/a.jpg'], ['9', 'x', null]]);
  });
  it('makes a page out of anything with a title', () => {
    const p = cleanPage({
      title: 'Golf\u202e', facts: [{ label: 'Level', value: 7 }, { label: 'Empty', value: '' }, 'x'], tags: ['a', 'a', {}], url: 'javascript:alert(1)',
      sections: [{ text: 'one\r\n\r\n\r\n\r\ntwo' }], lists: [{ title: 'None', rows: [] }], gallery: [{ picture: 'http://api.example.com/a.jpg' }]
    }, cars);
    const [{ rows }] = cleanPage({ title: 'x', lists: [{ rows: [{ title: 'a', find: ' Pack:\n a ' }, { title: 'b' }] }] }, cars).lists;
    expect(rows.map(r => r.find)).toEqual(['Pack: a', '']);
    const tiles = cleanPage({ title: 'x', lists: [{ rows: [{ title: 'Mk1', id: '7~mk1', picture: 'https://api.example.com/a.jpg' }, { title: 'Mk2', id: 'own:1', picture: 'https://elsewhere.com/a.jpg' }] }] }, cars).lists[0].rows;
    expect(tiles.map(r => [r.id, r.picture])).toEqual([['7~mk1', 'https://api.example.com/a.jpg'], ['', null]]);
    const [list] = cleanPage({ title: 'x', lists: [{ versions: 'Driven', rows: [{ title: 'a', shine: 'gold' }, { title: 'b', shine: 'url(x)' }] }] }, cars).lists;
    expect([list.versions, ...list.rows.map(r => r.shine)]).toEqual([1, 'gold', null]);
    expect(p).toMatchObject({ title: 'Golf', facts: [{ label: 'Level', value: '7' }], tags: ['a'], url: null, sections: [{ title: 'About', text: 'one\n\ntwo' }], lists: [], gallery: [] });
  });
  it('refuses what is not a page or a list', () => {
    expect(() => cleanPage(undefined, cars)).toThrow();
    expect(() => cleanPage({ title: ' ' }, cars)).toThrow();
    expect(() => cleanHits({ id: 1 }, cars)).toThrow();
  });
  it('gets a policy with its own websites and no more', () => {
    expect(policy(['a.com', 'b.com'], 'n')).toBe("default-src 'none'; script-src 'nonce-n' blob:; worker-src blob:; connect-src https://a.com https://b.com");
    expect(policy([], 'n')).toContain("connect-src 'none'");
  });
});

describe('a saved title', () => {
  it('comes back from a file as it went in', () => {
    const mine = [item({ status: 1, day: '2026-12-24', fav: true, note: 'Loud.' }), item({ id: 'own:5', title: 'Yugo', rating: 0 })];
    expect(fromFile(toFile(cars, mine), cars)).toEqual({ items: mine, skipped: 0 });
  });
  it('loses what it can not have', () => {
    expect(checkItem({ ...item(), rating: 4.3, status: 2, day: '2026-02-31', at: 9e15 }, cars)).toMatchObject({ rating: 0, status: null, day: null });
    expect(checkItem({ title: 'No id' }, cars)).toBeNull();
  });
  it('needs a reason to be kept', () => {
    expect(worthSaving(NOTHING)).toBe(false);
    expect(worthSaving({ ...NOTHING, status: 0 })).toBe(true);
  });
  it('is not undone by an older import, or one for another add-on', () => {
    expect(newerOf([item({ at: 5 })], [item({ at: 4 }), item({ id: '2', at: 1 })]).map(i => i.id)).toEqual(['2']);
    expect(() => fromFile(toFile({ ...cars, id: 'bikes' }, [item()]), cars)).toThrow('another add-on');
    expect(() => fromFile('{', cars)).toThrow();
  });
});

describe('the backup', () => {
  const kept = (id: string, at: number) => ({ ...NOTHING, id, at, rating: 2 });
  it('lets the newer side win and keeps notes here', () => {
    const { up, down, missing } = compare(
      [item({ id: 'new', at: 9 }), item({ id: 'old', at: 1, note: 'mine' }), item({ id: 'own:1' }), item({ id: 'just-a-note', rating: 0, note: 'x' })],
      [kept('new', 5), kept('old', 5), kept('elsewhere', 5)]
    );
    expect(up.map(i => i.id)).toEqual(['new']);
    expect(down).toEqual([{ ...item({ id: 'old', at: 5, rating: 2, note: 'mine' }) }]);
    expect(missing.map(k => k.id)).toEqual(['elsewhere']);
  });
  it('carries what was taken away to the other computer, and never brings it back', () => {
    const nothing = (id: string, at: number) => ({ ...NOTHING, id, at });
    const { up, down, off, late, missing } = compare(
      [item({ id: 'gone-there', at: 1 }), item({ id: 'gone-but-noted', at: 1, note: 'mine' }), item({ id: 'rated-again', at: 9 }), item({ id: 'only-a-note-now', at: 9, rating: 0, note: 'x' })],
      [nothing('gone-there', 5), nothing('gone-but-noted', 5), nothing('rated-again', 5), kept('only-a-note-now', 5), nothing('gone-everywhere', 5), kept('gone-here', 5), kept('gone-here-but-rated-there', 5)],
      new Map([['gone-here', 6], ['gone-here-but-rated-there', 4]])
    );
    expect(up.map(i => i.id)).toEqual(['rated-again', 'only-a-note-now']);
    expect(down).toEqual([item({ id: 'gone-but-noted', at: 5, rating: 0, note: 'mine' })]);
    expect(off).toEqual(['gone-there']);
    expect(late).toEqual(['gone-here']);
    expect(missing.map(k => k.id)).toEqual(['gone-here-but-rated-there']);
  });
});

describe('the list', () => {
  const sha = 'a'.repeat(40);
  const theirs = { id: 'x', repo: 'me/thing', path: '', ref: sha, hosts: ['a.com'] };
  it('takes ours, a fixed version, or a trusted author’s branch', () => {
    expect(readEntry({ id: 'cars', path: 'addons/cars' })?.badge).toBe('official');
    expect(readEntry(theirs)).toMatchObject({ badge: 'verified', base: `https://raw.githubusercontent.com/me/thing/${sha}/` });
    expect(readEntry({ ...theirs, ref: 'main', trusted: true })?.badge).toBe('trusted');
  });
  it.each([
    ['a branch without trusted', { ref: 'main' }], ['no websites', { hosts: undefined }], ['a path that climbs out', { path: '../other' }],
    ['a repo that is not one', { repo: 'me/thing/../../x' }], ['an id that poses as a link one', { id: 'a.b' }]
  ])('refuses %s', (_, wrong) => expect(readEntry({ ...theirs, ...wrong })).toBeNull());
  it('reads GitHub links', () => {
    expect(parseLink('https://github.com/me/thing')).toEqual({ repo: 'me/thing', ref: 'HEAD', path: '' });
    expect(parseLink('github.com/me/thing.git/')).toEqual({ repo: 'me/thing', ref: 'HEAD', path: '' });
    expect(parseLink('https://github.com/me/thing/tree/main/addons/cars')).toEqual({ repo: 'me/thing', ref: 'main', path: 'addons/cars' });
    expect(parseLink('https://github.com.evil.com/me/thing')).toBeNull();
    expect(parseLink('https://github.com/me')).toBeNull();
  });
});

describe('an add-on from files', () => {
  const json = new File([JSON.stringify(file)], 'addon.json');
  it('needs both files and can not take a listed one’s place', async () => {
    await expect(fromFiles([json])).rejects.toThrow('together');
    await expect(fromFiles([new File(['x'], 'addon.js')])).rejects.toThrow('addon.json');
    await expect(fromFiles([new File(['{'], 'addon.json')])).rejects.toThrow('not valid');
    expect(await fromFiles([new File(['go()'], 'addon.js'), json])).toMatchObject({ addon: { id: 'file.cars' }, badge: 'link', code: 'go()' });
  });
});
