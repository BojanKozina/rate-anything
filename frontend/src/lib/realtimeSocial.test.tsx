// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

type Handler = (payload: { new?: Record<string, unknown>; old?: Record<string, unknown> }) => void;

const listeners = new Map<string, Handler>();
const removeChannel = vi.fn(async (_ch: unknown) => 'ok');
const clearProfileCache = vi.fn();
const forgetFriends = vi.fn();
const forgetCommunity = vi.fn();
const forgetTwins = vi.fn();

const mockChannel = {
  on: (_type: string, filter: { table: string }, cb: Handler) => {
    listeners.set(filter.table, cb);
    return mockChannel;
  },
  subscribe: () => mockChannel
};

vi.mock('./supabaseClient', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: 'me' } } }) },
    channel: () => mockChannel,
    from: () => {
      const q = { select: () => q, eq: () => q, or: async () => ({ data: [{ follower_id: 'me', followee_id: 'friend1' }], error: null }) };
      return q;
    },
    removeChannel: (ch: unknown) => removeChannel(ch)
  }
}));

vi.mock('@/features/profile/api', () => ({ clearProfileCache: () => clearProfileCache() }));
vi.mock('@/features/home/widgets/data', () => ({
  forgetFriends: (u: string) => forgetFriends(u),
  forgetCommunity: () => forgetCommunity(),
  forgetTwins: () => forgetTwins()
}));

const { useRealtimeSocial } = await import('./realtimeSocial');

function Probe({ signedIn }: { signedIn: boolean }) {
  useRealtimeSocial(signedIn);
  return null;
}

describe('useRealtimeSocial', () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;

  afterEach(() => {
    if (root) act(() => root!.unmount());
    host?.remove();
    root = null;
    host = null;
    listeners.clear();
    vi.clearAllMocks();
  });

  it('subscribes on sign-in, dispatches events for follows/user_media/notifications, and removes channel on sign-out', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(<Probe signedIn />);
      await Promise.resolve();
    });

    expect([...listeners.keys()].sort()).toEqual(['follows', 'notifications', 'user_media']);

    const feedEvents = vi.fn();
    const friendsEvents = vi.fn();
    const activityEvents = vi.fn();
    window.addEventListener('ra-feed-changed', feedEvents);
    window.addEventListener('ra-friends-changed', friendsEvents);
    window.addEventListener('ra-friends-activity', activityEvents);

    // Unrelated follow event is ignored
    listeners.get('follows')!({ new: { follower_id: 'other1', followee_id: 'other2' } });
    expect(feedEvents).not.toHaveBeenCalled();

    // Follow involving me triggers feed + friends invalidation
    listeners.get('follows')!({ new: { follower_id: 'other1', followee_id: 'me' } });
    expect(clearProfileCache).toHaveBeenCalledTimes(1);
    expect(forgetFriends).toHaveBeenCalledWith('me');
    expect(forgetTwins).toHaveBeenCalledTimes(1);
    expect(feedEvents).toHaveBeenCalledTimes(1);
    expect(friendsEvents).toHaveBeenCalledTimes(1);

    // Strangers are ignored; a burst of friend writes coalesces into one debounced refresh
    vi.useFakeTimers();
    feedEvents.mockClear();
    forgetFriends.mockClear();
    listeners.get('user_media')!({ new: { user_id: 'stranger', media_id: 1 } });
    listeners.get('user_media')!({ new: { user_id: 'friend1', media_id: 99 } });
    listeners.get('user_media')!({ new: { user_id: 'friend1', media_id: 100 } });
    expect(activityEvents).not.toHaveBeenCalled();
    vi.advanceTimersByTime(250);
    expect(activityEvents).toHaveBeenCalledTimes(1);
    expect(feedEvents).toHaveBeenCalledTimes(1);
    expect(forgetFriends).toHaveBeenCalledTimes(1);
    // a friend rating something does not make them less of a twin
    expect(forgetTwins).toHaveBeenCalledTimes(1);
    listeners.get('user_media')!({ new: { user_id: 'stranger', media_id: 2 } });
    vi.advanceTimersByTime(250);
    expect(activityEvents).toHaveBeenCalledTimes(1);
    // Your own write reloads nobody else's things
    listeners.get('user_media')!({ new: { user_id: 'me', media_id: 3 } });
    vi.advanceTimersByTime(250);
    expect(activityEvents).toHaveBeenCalledTimes(1);
    expect(friendsEvents).toHaveBeenCalledTimes(1);
    vi.useRealTimers();

    // Sign-out removes channel
    await act(async () => {
      root!.render(<Probe signedIn={false} />);
    });
    expect(removeChannel).toHaveBeenCalledWith(mockChannel);

    window.removeEventListener('ra-feed-changed', feedEvents);
    window.removeEventListener('ra-friends-changed', friendsEvents);
    window.removeEventListener('ra-friends-activity', activityEvents);
  });
});
