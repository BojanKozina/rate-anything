import { expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ refuse: false, saved: [] as object[] }));
vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'me' } } } }), onAuthStateChange: () => {} },
    from: () => ({
      select: () => ({ eq: async () => ({ data: [{ key: 'game:old' }], error: null }) }),
      upsert: async (row: object) => (db.refuse ? { error: new Error('no') } : (db.saved.push(row), { error: null })),
      delete: () => ({ eq: () => ({ eq: async () => ({ error: db.refuse ? new Error('no') : null }) }) })
    })
  }
}));
const { hiddenKeys, loadHidden, setHidden } = await import('./data');
const t2 = { key: 'game:t2', title: 'Terraria 2' };

it('hides a title at once, and brings it back when that could not be saved', async () => {
  await loadHidden();
  db.refuse = true;
  const run = setHidden(t2, true);
  expect(hiddenKeys()).toEqual(['game:old', 'game:t2']);
  await expect(run).rejects.toThrow();
  expect(hiddenKeys()).toEqual(['game:old']);

  db.refuse = false;
  await setHidden(t2, true);
  expect(db.saved).toEqual([{ user_id: 'me', ...t2 }]);
  await setHidden(t2, false);
  expect(hiddenKeys()).toEqual(['game:old']);
});
