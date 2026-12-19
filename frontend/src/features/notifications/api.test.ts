// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const updateNotif = vi.fn();
const upsertSeen = vi.fn();
const notifRows = vi.fn();

vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'me' } } } }) },
    rpc: (name: string) => {
      if (name === 'my_settings') {
        return { maybeSingle: async () => ({ data: { notification_prefs: {} }, error: null }) };
      }
      return Promise.resolve({ data: [], error: null });
    },
    from: (table: string) => {
      if (table === 'notifications') {
        return {
          select: () => ({
            eq: () => ({
              is: () => ({
                order: () => ({
                  limit: async () => ({ data: notifRows(), error: null })
                })
              })
            })
          }),
          update: (patch: unknown) => ({
            eq: () => ({
              in: async (_col: string, ids: number[]) => {
                updateNotif(patch, ids);
                return { error: null };
              }
            })
          })
        };
      }
      if (table === 'notification_seen') {
        return {
          select: () => ({
            eq: async () => ({ data: [], error: null })
          }),
          upsert: async (rows: unknown[]) => {
            upsertSeen(rows);
            return { error: null };
          }
        };
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            in: async () => ({
              data: [{ id: 'u2', username: 'alice', profile_image_url: null, avatar_color: null }],
              error: null
            })
          })
        };
      }
      return {
        select: () => ({
          in: async () => ({ data: [], error: null })
        })
      };
    }
  }
}));

vi.mock('@/features/library/api', () => ({
  FRESH_MS: 60_000,
  cachedLibrary: () => [],
  fetchLibrary: async () => [],
  libraryOwner: () => 'me'
}));

const { fetchFeed, markRead, dismiss } = await import('./api');

describe('notifications api (table + notification_seen)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    notifRows.mockReturnValue([
      {
        id: 42,
        kind: 'accepted',
        actor_id: 'u2',
        media_id: null,
        rating: null,
        read_at: null,
        dismissed_at: null,
        created_at: '2026-12-17T10:00:00Z'
      }
    ]);
  });

  it('hydrates rows from public.notifications and routes markRead/dismiss by key type', async () => {
    const feed = await fetchFeed(true);
    expect(feed.notes).toHaveLength(1);
    expect(feed.notes[0]).toMatchObject({
      key: 'acc:u2',
      kind: 'accepted',
      lead: 'alice',
      read: false
    });

    await markRead('me', ['acc:u2', 'streak:7']);
    expect(updateNotif).toHaveBeenCalledWith(
      expect.objectContaining({ read_at: expect.any(String) }),
      [42]
    );
    expect(upsertSeen).toHaveBeenCalledWith([
      expect.objectContaining({ user_id: 'me', key: 'streak:7', read_at: expect.any(String) })
    ]);

    await dismiss('me', 'acc:u2');
    expect(updateNotif).toHaveBeenCalledWith(
      expect.objectContaining({ dismissed_at: expect.any(String) }),
      [42]
    );
  });

  it('coalesces concurrent fetchFeed(true) calls into one query round', async () => {
    const [a, b, c] = await Promise.all([fetchFeed(true), fetchFeed(true), fetchFeed(true)]);
    expect(notifRows).toHaveBeenCalledTimes(1);
    expect(b).toBe(a);
    expect(c).toBe(a);
    await fetchFeed(true);
    expect(notifRows).toHaveBeenCalledTimes(2);
  });
});
