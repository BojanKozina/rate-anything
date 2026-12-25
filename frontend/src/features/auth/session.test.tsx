// @vitest-environment jsdom
/** The real supabase-js against a pretend server: what it announces, and when, is what broke here. */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/components/PatternWaves', () => ({ default: () => null }));
vi.mock('@/components/RotatingText', () => ({ default: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '');
const exp = Math.floor(Date.now() / 1000) + 3600;
const user = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', aud: 'authenticated', email: 'a@b.co', user_metadata: {} };
const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, exp })}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user };
const calls: string[] = [];
let offline = false;
const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
vi.stubGlobal('fetch', async (i: RequestInfo | URL, init?: RequestInit) => {
  const u = i instanceof Request ? i.url : String(i);
  calls.push(`${init?.method ?? 'GET'} ${u}`);
  await new Promise(r => setTimeout(r, 5));
  if (offline) throw new TypeError('Failed to fetch');
  if (u.includes('/verify')) return json(session);
  if (u.includes('/logout')) return new Response(null, { status: 204 });
  if (u.includes('/auth/v1/user')) return json(user);
  if (u.includes('/user_media')) return json([{ media_id: 1, status: 'finished', rating: 5, created_at: '2026-01-01' }]);
  if (u.includes('/media?')) return json([{ id: 1, name: 'Private', media_type: 'game', release_date: null, external_id: '1' }]);
  return json([]);
});
const wait = (ms: number) => act(() => new Promise<void>(r => setTimeout(r, ms)));
const type = (el: HTMLInputElement, v: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});

const { supabase } = await import('@/lib/supabaseClient');
const { default: AuthPage } = await import('./AuthPage');
const { signOut } = await import('./signOut');
const library = await import('@/features/library/api');

beforeEach(() => { offline = false; calls.length = 0; });

it('asks for the new password after the emailed code, then lets them in', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(
    <MemoryRouter><Routes><Route path="/" element={<AuthPage />} /><Route path="/home" element={<p>HOME</p>} /></Routes></MemoryRouter>
  ));
  await wait(50);
  const form = (t: string) => [...host.querySelectorAll('button')].find(b => b.textContent!.includes(t))!.closest('form')!;
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent!.includes('Forgot password?'))!.click());
  await type(form('Send code').querySelector('input')!, 'a@b.co');
  await act(async () => form('Send code').requestSubmit());
  await wait(50);
  for (const [i, box] of [...form('Reset password').querySelectorAll('input')].entries()) await type(box, String(i + 1));
  await act(async () => form('Reset password').requestSubmit());
  await wait(50);
  expect(host.textContent).not.toBe('HOME');
  const reset = form('Save new password');
  for (const box of reset.querySelectorAll('input')) await type(box, 'a-new-password');
  await act(async () => reset.requestSubmit());
  await wait(1400);
  expect(calls.filter(c => c.startsWith('PUT') && c.includes('/user'))).toHaveLength(1);
  expect(calls.some(c => c.includes('scope=others'))).toBe(true);
  expect(host.textContent).toBe('HOME');
  await act(async () => root.unmount());
});

it('logs out this device only, also without internet, and keeps nothing for the next account', async () => {
  await library.fetchLibrary(user.id);
  expect(library.cachedLibrary()).toHaveLength(1);
  const late = library.fetchLibrary(user.id).then(() => { library.clearLibraryCache(); return library.fetchLibrary(user.id); });
  await new Promise(r => setTimeout(r));
  await signOut();
  await late.catch(() => {});
  expect(library.cachedLibrary()).toHaveLength(0);
  expect(calls.filter(c => c.includes('/logout')).every(c => c.includes('scope=local'))).toBe(true);
  expect((await supabase.auth.getSession()).data.session).toBeNull();

  await supabase.auth.verifyOtp({ email: 'a@b.co', token: '123456', type: 'recovery' });
  offline = true;
  await signOut();
  expect((await supabase.auth.getSession()).data.session).toBeNull();
});
