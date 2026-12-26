import { afterEach, expect, it, vi } from 'vitest';
import { ask, refusal } from '../../../../supabase/functions/_shared/upstream';
import { pickBook } from '../../../../supabase/functions/_shared/catalog';

afterEach(() => vi.unstubAllGlobals());
const failWith = async (answer: () => Promise<Response>) => {
  vi.stubGlobal('fetch', vi.fn(answer));
  return refusal(await ask('https://source.example').catch((e: unknown) => e), {});
};

it('passes "too many requests" on with how long to wait', async () => {
  const r = await failWith(async () => new Response('', { status: 429, headers: { 'Retry-After': '7' } }));
  expect([r.status, r.headers.get('Retry-After')]).toEqual([429, '7']);
  const unsaid = await failWith(async () => new Response('', { status: 429 }));
  expect(unsaid.headers.get('Retry-After')).toBe('20');
});

it('says when a source took too long', async () => {
  expect((await failWith(async () => { throw new DOMException('late', 'TimeoutError'); })).status).toBe(504);
});

it('does not take one Japanese or Russian book for another', () => {
  const hit = (title: string) => ({ title, year: null, developers: [] });
  const ours = { name: '罪と罰', year: null, authors: [] };
  expect(pickBook(ours, [hit('Преступление и наказание')])).toBeNull();
  expect(pickBook(ours, [hit('罪と罰')])?.title).toBe('罪と罰');
});
