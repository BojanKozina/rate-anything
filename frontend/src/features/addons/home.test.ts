import { expect, it } from 'vitest';
import { checkAddon, NOTHING } from './contract';
import type { Item } from './contract';
import { beside, count, figuresOf, glow, luminance, one, roomsOf, shade, topOf, totalOf, under } from './home';

const file = { id: 'cars', name: 'Cars', about: 'x', icon: 'car', statuses: ['Dream car', 'Driven'], manual: true };
const cars = checkAddon({ ...file, word: ['car', 'cars'], countBy: 'Country' });
const item = (id: string, p: Partial<Item> = {}): Item => ({ id, title: id, subtitle: '', picture: null, url: null, facts: [], ...NOTHING, at: 1, added: 1, ...p });

it.each(['#fff200', '#ffffff', '#05060a', '#000000', '#0000ff', '#c0453b', null])('keeps light text readable on %s', c => {
  const l = luminance(shade(c));
  expect(l).toBeLessThanOrEqual(0.036);
  expect(l).toBeGreaterThan(0.02);
});

it('shows short numbers big and leaves the rest in the table', () => {
  const f = (label: string, value: string) => ({ label, value });
  const stats = [f('Strength', '25 (+7)'), f('Rating', '1/4 (50 XP)'), f('Wheelbase', '1,840 mm (72.4 in)'), f('Price', '€0.10'), f('Speed', 'walk 20 ft.'), f('Doors', '2 or 4, by market')];
  const { figures, rest } = figuresOf(stats);
  expect(figures.map(x => [x.big, x.small])).toEqual([['25', '+7'], ['1/4', '50 XP'], ['1,840 mm', '72.4 in'], ['€0.10', '']]);
  expect(rest.map(x => x.label)).toEqual(['Speed', 'Doors']);
  expect(figuresOf(stats.slice(0, 2))).toEqual({ figures: [], rest: stats.slice(0, 2) });
});

it('keeps what moves behind the page dark, and gives a group its search', () => {
  for (const c of ['#fff200', '#0000ff', null]) for (const g of glow(c)) expect(luminance([1, 3, 5].map(i => parseInt(g.slice(i, i + 2), 16)))).toBeLessThan(0.08);
  const at = 'https://a.example.com/x.jpg';
  const web = { ...file, hosts: ['a.example.com'] };
  expect(checkAddon({ ...web, groups: [{ name: 'Fiat', picture: at }, { name: 'Old', find: 'classic' }] }).groups).toEqual([{ name: 'Fiat', find: 'Fiat', picture: at }, { name: 'Old', find: 'classic', picture: null }]);
  const once = checkAddon({ ...web, groups: [{ name: 'Fiat', picture: at }, { name: 'No picture' }] });
  expect(checkAddon(JSON.parse(JSON.stringify(once)))).toEqual(once); // read back from disk it passes through here again
  for (const groups of [[{ name: 'x', picture: 'https://b.example.com/x.jpg' }], [{ name: 'x' }, { name: 'x' }], [{}]]) expect(() => checkAddon({ ...web, groups })).toThrow();
  expect(() => checkAddon({ ...file, groups: [{ name: 'x' }] })).toThrow();
});

it('has a room for every status, and one for titles without', () => {
  const [a, b, c] = [item('a', { status: 0 }), item('b', { status: 0 }), item('c', { rating: 4 })];
  expect(roomsOf(cars, [a, b], a).map(r => [r.name, r.all, r.items.length])).toEqual([['Dream car', 2, 1], ['Driven', 0, 0]]);
  expect(roomsOf(cars, [a, c], null).at(-1)).toMatchObject({ name: 'No status', all: 1 });
  expect(roomsOf({ ...cars, statuses: [] }, [], null).map(r => r.name)).toEqual(['On your shelf']);
});

it('lays a room out by how many it shows', () => {
  const row = (shape: 'wide' | 'square' | 'portrait', n: number) => Array.from({ length: n }, (_, i) => (beside(shape, n, i) ? 's' : 'b')).join('');
  expect([row('wide', 2), row('wide', 3), row('square', 3), row('portrait', 3), row('portrait', 4), row('portrait', 5)]).toEqual(['ss', 'bbb', 'sbb', 'sss', 'sbbb', 'bbbbb']);
});

it('counts and names what is there', () => {
  const from = (id: string, value: string) => item(id, { facts: [{ label: 'Country', value }] });
  expect(topOf(cars, [from('a', 'Italy'), from('b', 'Germany'), from('c', 'Germany'), item('d')])).toEqual([['Germany', 2], ['Italy', 1]]);
  expect([count(cars, 1), count(cars, 2), one(cars)]).toEqual(['1 car', '2 cars', 'a car']);
  const plain = checkAddon(file);
  expect([count(plain, 0), one(plain), one({ ...plain, word: ['album', 'albums'] }), topOf(plain, [from('a', 'Italy')])]).toEqual(['0 titles', 'a title', 'an album', []]);
  expect(under(from('a', 'Italy'))).toBe('Italy');
});

it('adds up what is owned, in one currency', () => {
  const shop = checkAddon({ ...file, total: { word: 'Worth', fact: 'Price', status: 'Driven' } });
  const at = (id: string, value: string, status = 1) => item(id, { status, facts: [{ label: 'Price', value }] });
  expect(totalOf(shop, [at('a', '€0.10'), at('b', '€1,200.35'), at('c', '$9'), at('d', '€50', 0), item('e', { status: 1 })])).toBe('€1,200.45');
  expect([totalOf(shop, []), totalOf(cars, [at('a', '€1')])]).toEqual([null, null]);
});

it.each([['one word', { word: ['car'] }], ['six starters', { starters: [...'abcdef'] }], ['an empty starter', { starters: [''] }], ['a list to count by', { countBy: ['x'] }], ['art outside the picture', { art: [50, 0, 60, 50] }], ['a total of a status it lacks', { total: { word: 'Worth', fact: 'Price', status: 'Sold' } }]])(
  'refuses %s', (_, wrong) => expect(() => checkAddon({ ...file, ...wrong })).toThrow());
