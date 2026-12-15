// @vitest-environment jsdom
/**
 * The answer has to outlive the component.
 *
 * Every guarded route wraps its own RequireAuth, so each navigation mounts a new
 * one. Starting from `null` there blanked the app and awaited an auth check on
 * every page change — which is most of what made moving between the home and a
 * profile feel slow.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

let session: object | null = { user: { id: 'u1' } };
let announce: ((event: string, session: object | null) => void) | null = null;
const getSession = vi.fn(async () => ({ data: { session } }));

vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: () => getSession(),
      getUser: async () => ({ data: { user: {} }, error: null }),
      onAuthStateChange: (fn: (e: string, s: object | null) => void) => {
        announce = fn;
        return { data: { subscription: { unsubscribe: () => void (announce = null) } } };
      }
    }
  }
}));

const { useSession } = await import('./useSession');

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

let seen: (boolean | null)[] = [];
let host: HTMLDivElement;

function Probe() {
  seen.push(useSession());
  return null;
}

const mount = async () => {
  const root = createRoot(host);
  await act(async () => root.render(<Probe />));
  return () => act(() => root.unmount());
};

beforeEach(() => {
  seen = [];
  session = { user: { id: 'u1' } };
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => host.remove());

it('blanks only on the first check of a session, not on every navigation', async () => {
  const first = await mount();
  expect(seen[0]).toBeNull(); // nothing known yet: the guard shows the ground colour
  expect(seen.at(-1)).toBe(true);
  first();

  seen = [];
  const second = await mount();
  // the second page knows before it renders, so there is no blank frame
  expect(seen[0]).toBe(true);
  second();
});

it('still believes the server over what it remembered', async () => {
  (await mount())();
  seen = [];
  session = null;
  const open = await mount();
  expect(seen[0]).toBe(true);
  expect(seen.at(-1)).toBe(false);
  open();
});

it('forgets the moment the session ends', async () => {
  const open = await mount();
  await act(async () => announce?.('SIGNED_OUT', null));
  expect(seen.at(-1)).toBe(false);
  open();

  seen = [];
  session = null;
  (await mount())();
  expect(seen[0]).toBe(false);
});
