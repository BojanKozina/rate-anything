// @vitest-environment jsdom
/**
 * What the buttons actually do.
 *
 * The two that matter are Ignore, which must write nothing for five seconds so
 * Undo can call it off, and Dismiss, which must take the row away before the write
 * lands. The rest is tab filtering and the counts agreeing with what is on screen.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { opensWith } from '@/features/library/menuTag';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Feed } from './api';
import type { Note } from './data';

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

const fetchFeed = vi.fn<(force?: boolean) => Promise<Feed>>();
const markRead = vi.fn(async () => {});
const dismiss = vi.fn(async () => {});
const restore = vi.fn(async () => {});
const acceptFriend = vi.fn(async () => {});
const dropFriend = vi.fn(async () => {});

vi.mock('./api', () => ({
  // no cache in a test: each case states the feed it is about
  cachedFeed: () => null,
  clearFeedCache: () => {},
  FEED_CHANGED: 'ra-feed-changed',
  useBadge: () => 0,
  fetchFeed: (force?: boolean) => fetchFeed(force),
  markRead: (...a: unknown[]) => markRead(...(a as [])),
  dismiss: (...a: unknown[]) => dismiss(...(a as [])),
  restore: (...a: unknown[]) => restore(...(a as []))
}));
vi.mock('@/features/profile/api', () => ({
  acceptFriend: (...a: unknown[]) => acceptFriend(...(a as [])),
  dropFriend: (...a: unknown[]) => dropFriend(...(a as []))
}));
vi.mock('@/features/library/api', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  cachedLibrary: () => [],
  fetchLibrary: async () => [],
  libraryOwner: () => 'me'
}));

const { default: NotificationsPage } = await import('./NotificationsPage');

const note = (over: Partial<Note> = {}): Note => ({
  key: 'k1',
  kind: 'rated',
  tab: 'activity',
  at: new Date().toISOString(),
  who: { id: 'u2', username: 'noor', avatar: null, colour: null },
  media: { id: 1, title: 'Dishonored 2', type: 'game', cover: null },
  lead: 'noor',
  rest: ' rated Dishonored 2 ★ 5.',
  read: false,
  ...over
});

const request = (over: Partial<Note> = {}) =>
  note({ key: 'req:u2', kind: 'request', tab: 'requests', media: null, rest: ' wants to be friends.', meta: '2 mutual friends · just now', ...over });

const feed = (notes: Note[]): Feed => ({ me: 'me', notes, prefs: { requests: true, ratings: true, left: true, streak: true, likes: true, addons: true, coming: true, paused: false } });

let host: HTMLDivElement;
let root: Root;

const Elsewhere = () => <p>elsewhere {JSON.stringify(useLocation().state)}</p>;
const show = async (f: Feed) => {
  fetchFeed.mockResolvedValue(f);
  await act(async () => {
    root = createRoot(host);
    root.render(
      <MemoryRouter initialEntries={['/notifications']}>
        <Routes>
          <Route path="/notifications" element={<div {...opensWith({ title: 'Hades' })}><NotificationsPage /></div>} />
          <Route path="*" element={<Elsewhere />} />
        </Routes>
      </MemoryRouter>
    );
  });
};

const text = () => host.textContent ?? '';
const button = (label: string | RegExp) =>
  [...host.querySelectorAll('button')].find(b =>
    typeof label === 'string' ? b.textContent?.trim() === label : label.test(b.textContent ?? '')
  );
const byLabel = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`) ?? undefined;
const click = async (el: Element | undefined) => {
  expect(el, 'button not found').toBeTruthy();
  await act(async () => void el!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
};

beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it('a title opened over another one leads back to it', async () => {
  await show(feed([note()]));
  await click(button(/Dishonored 2/));
  expect(text()).toContain('elsewhere {"title":"Hades"}');
});

describe('friend requests', () => {
  it('takes the request away on accept and says so', async () => {
    await show(feed([request()]));
    await click(byLabel('Accept noor'));
    expect(acceptFriend).toHaveBeenCalledWith('me', 'u2');
    expect(text()).toContain('You and noor are friends');
    expect(byLabel('Accept noor')).toBeFalsy();
  });

  it('writes nothing for five seconds after a decline, so Undo can call it off', async () => {
    vi.useFakeTimers();
    await show(feed([request()]));
    await click(byLabel('Ignore noor'));
    expect(text()).toContain('Request ignored');
    expect(dropFriend).not.toHaveBeenCalled();

    await act(async () => void vi.advanceTimersByTime(4000));
    expect(dropFriend).not.toHaveBeenCalled();
    await click(button('Undo'));
    await act(async () => void vi.advanceTimersByTime(5000));
    // undone inside the window: the request is still there and nothing was written
    expect(dropFriend).not.toHaveBeenCalled();
    expect(byLabel('Ignore noor')).toBeTruthy();
    vi.useRealTimers();
  });

  it('writes the decline once the window has passed', async () => {
    vi.useFakeTimers();
    await show(feed([request()]));
    await click(byLabel('Ignore noor'));
    await act(async () => void vi.advanceTimersByTime(5100));
    expect(dropFriend).toHaveBeenCalledWith('me', 'u2');
    expect(text()).not.toContain('Request ignored');
    vi.useRealTimers();
  });
  it('still sends a decline when the panel closes inside the Undo window', async () => {
    vi.useFakeTimers();
    await show(feed([request()]));
    await click(byLabel('Ignore noor'));
    act(() => root.unmount());
    expect(dropFriend).toHaveBeenCalledWith('me', 'u2');
    vi.useRealTimers();
  });
});

describe('reading and dismissing', () => {
  it('marks a row read where it stands and opens its target', async () => {
    await show(feed([note({})]));
    await click(button(/rated Dishonored 2/));
    expect(markRead).toHaveBeenCalledWith('me', ['k1']);
    expect(text()).toContain('elsewhere');
  });

  it('brings a row back and says so when dismissing it fails', async () => {
    dismiss.mockRejectedValueOnce(new Error('The server said no.'));
    await show(feed([note()]));
    await click(byLabel('Dismiss notification'));
    expect(byLabel('Dismiss notification')).toBeTruthy();
    expect(text()).toContain('The server said no.');
  });

  it('takes a dismissed row away at once, and puts it back on Undo', async () => {
    await show(feed([note({})]));
    await click(byLabel('Dismiss notification'));
    expect(dismiss).toHaveBeenCalledWith('me', 'k1');
    expect(text()).not.toContain('rated Dishonored 2');

    await click(button('Undo'));
    expect(restore).toHaveBeenCalledWith('me', 'k1');
    expect(text()).toContain('rated Dishonored 2');
  });

  it('clears every dot at once, and then has nothing left to offer', async () => {
    await show(feed([note({ key: 'a' }), note({ key: 'b' })]));
    await click(button('Mark all read'));
    expect(markRead).toHaveBeenCalledWith('me', ['a', 'b']);
    expect(button('Mark all read')).toBeFalsy();
  });
});

describe('the tabs', () => {
  it('keeps requests out of Activity and ratings out of Friend requests', async () => {
    await show(feed([request(), note({ key: 'a' })]));
    await click(button(/^Activity/));
    expect(text()).not.toContain('wants to be friends');
    expect(text()).toContain('rated Dishonored 2');

    await click(button(/^Friend requests/));
    expect(text()).toContain('wants to be friends');
    expect(text()).not.toContain('rated Dishonored 2');
  });

  it('says so per tab when a tab is empty', async () => {
    await show(feed([request()]));
    await click(button(/^Activity/));
    expect(text()).toContain('You’re all caught up');
  });

  it('is all caught up when there is nothing at all', async () => {
    await show(feed([]));
    expect(text()).toContain('You’re all caught up');
  });
});

describe('settings', () => {
  it('opens the notification settings', async () => {
    await show(feed([note({})]));
    await click(byLabel('Notification settings'));
    expect(text()).toContain('elsewhere');
  });

  it('says it is paused instead of showing anything', async () => {
    await show({ ...feed([]), prefs: { requests: true, ratings: true, left: true, streak: true, likes: true, addons: true, coming: true, paused: true } });
    expect(text()).toContain('Notifications are paused');
  });
});
