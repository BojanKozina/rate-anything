// @vitest-environment jsdom
/** A saved session whose account is gone (deleted, or the database wiped) signs out. */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

const signOut = vi.fn(async (_o: unknown) => ({ error: null }));
vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'gone' } } } }),
      getUser: async () => ({ data: { user: null }, error: { status: 403, message: 'User from sub claim in JWT does not exist' } }),
      signOut: (o: unknown) => signOut(o),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } })
    }
  }
}));
const { useSession } = await import('./useSession');

it('signs out when the server no longer knows the user', async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  const seen: (boolean | null)[] = [];
  const Probe = () => (seen.push(useSession()), null);
  await act(async () => createRoot(document.createElement('div')).render(<Probe />));
  expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  expect(seen.at(-1)).toBe(false);
});
