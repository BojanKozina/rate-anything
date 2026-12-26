// @vitest-environment jsdom
/**
 * Which of the six profiles the page draws.
 *
 * Mine, someone else's, a friend's, a private stranger's, an empty one and one
 * being edited are the same component with two booleans flipped, and the one that
 * matters is the private stranger: the page must not render stats, Top 4 or tabs
 * for them. The database is what actually withholds the data — these tests are
 * about the page agreeing with it rather than painting an empty shell.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { STATUS } from '@/features/library/shelf';
import type { LibraryItem } from '@/features/library/api';
import type { Profile } from './api';

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.IntersectionObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
  globalThis.ResizeObserver ??= globalThis.IntersectionObserver as unknown as typeof ResizeObserver;
});

class NoSuchUser extends Error {}
const fetchProfile = vi.fn<(u: string | null) => Promise<Profile>>();
const dropFriend = vi.fn(async () => {});
const askFriend = vi.fn(async () => {});
const saveProfile = vi.fn(async () => {});
const saveFavourites = vi.fn(async () => {});
const saveShelf = vi.fn(async () => 7);
const findPeople = vi.fn(async (q: string) => [{ id: 'u9', username: `${q}_stranger`, colour: null, photo: null, mutual: 2, tie: 'none' }]);

vi.mock('./api', () => ({
  NoSuchUser,
  // no cache in a test: every case states the profile it is about
  cachedProfile: () => null,
  clearProfileCache: () => {},
  fetchProfile: (u: string | null) => fetchProfile(u),
  askFriend: (...a: unknown[]) => askFriend(...(a as [])),
  acceptFriend: vi.fn(async () => {}),
  dropFriend: (...a: unknown[]) => dropFriend(...(a as [])),
  saveProfile: (...a: unknown[]) => saveProfile(...(a as [])),
  saveFavourites: (...a: unknown[]) => saveFavourites(...(a as [])),
  saveShelf: (...a: unknown[]) => saveShelf(...(a as [])),
  deleteShelf: vi.fn(async () => {}),
  uploadPhoto: vi.fn(async () => 'x'),
  photoProblem: () => '',
  findPeople: (q: string) => findPeople(q),
  fetchSuggestions: vi.fn(async () => []),
  fetchAllFriends: vi.fn(async () => []),
  dismissSuggestion: vi.fn(async () => {}),
  SEARCH_MIN: 2,
  SEARCH_MAX: 20,
  PHOTO_TYPES: ['image/png'],
  nameFree: vi.fn(async (name: string) => name !== 'taken')
}));

// Both boot a Supabase client at import time, which needs a browser it has not got.
const deleteReview = vi.fn(async () => true);
const fetchLibrary = vi.fn(async (): Promise<LibraryItem[]> => []);
vi.mock('@/features/notifications/api', () => ({ fetchFeed: async () => ({ notes: [] }), clearFeedCache: () => {} }));
vi.mock('@/features/home/widgets/data', () => ({ fetchTwins: async () => [], fetchFriendFeed: async () => [] }));
vi.mock('@/features/left/data', () => ({
  openLeave: () => {},
  useFriends: () => [],
  useLeft: () => ({ waiting: [] })
}));
vi.mock('@/features/library/api', () => ({
  STATUS: { finished: 'finished' },
  deleteReview: (...a: unknown[]) => deleteReview(...(a as [])),
  FRESH_MS: 60_000,
  cachedLibrary: () => [],
  fetchLibrary: () => fetchLibrary(),
  onLibraryChange: () => () => {},
  errText: (_e: unknown, fallback: string) => fallback
}));
// the real status store opens a realtime socket that outlives the test
vi.mock('@/lib/appStatus', () => ({
  useAppStatus: () => ({ dev: false, maintenance: false, message: '', min_version: '0.0.0', banner: null, suspended: null }),
  useUserViewPreview: () => false,
  setUserViewPreview: () => {},
  refreshStatus: async () => {}
}));

const { default: ProfilePage } = await import('./ProfilePage');

const item = (p: Partial<LibraryItem> & { mediaId: number }): LibraryItem => ({
  externalId: null, title: `Item ${p.mediaId}`, type: 'game', cover: null, year: '2020',
  status: STATUS.finished, favourited: false, rating: 4, addedAt: '2026-12-01T10:00:00Z',
  finishedAt: '2026-12-02T10:00:00Z', finishedPrecision: null, releaseDate: null,
  search: 'item', ratedAt: '2026-12-03T10:00:00Z', ...p
});

const profile = (p: Partial<Profile> = {}): Profile => ({
  header: { id: 'u2', username: 'noor', bio: 'Mostly movies.', photo: null, colour: 'lilac', isPublic: true, visibility: 'public', blocked: false, muted: false },
  me: 'u1',
  mine: false,
  tie: 'none',
  locked: false,
  items: [item({ mediaId: 1 })],
  reviews: [{ id: 1, mediaId: 1, rating: 5, headline: null, spoiler: false, body: 'Ruined me in the best way.', createdAt: '2026-12-04T10:00:00Z', title: 'Item 1', type: 'game', cover: null }],
  favourites: [{ kind: 'game', slot: 0, mediaId: 1, title: 'Item 1', cover: null }],
  shelves: [],
  hiddenShelves: 0,
  friends: [],
  friendTotal: 0,
  ...p
});

let host: HTMLDivElement;
let root: Root;

const at = async (path: string) => {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path=":handle" element={<ProfilePage />} />
        </Routes>
      </MemoryRouter>
    );
  });
};

const show = async (p: Profile, handle = p.header.username) => {
  fetchProfile.mockResolvedValue(p);
  await at(`/@${handle}`);
};

const text = () => host.textContent ?? '';
const button = (label: string | RegExp) =>
  [...host.querySelectorAll('button')].find(b =>
    typeof label === 'string' ? b.textContent?.trim() === label : label.test(b.textContent ?? '')
  );
/**
 * Typing into a controlled field.
 *
 * React patches `value` on the element with a tracker and swallows the change
 * event when the value it sees has not moved — which is exactly what assigning
 * `el.value` does. Going through the prototype's setter leaves the tracker stale,
 * so React believes the user typed.
 */
const type = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  await act(async () => void el.dispatchEvent(new Event('input', { bubbles: true })));
};

const click = async (el: Element | undefined) => {
  expect(el, 'button not found').toBeTruthy();
  await act(async () => void el!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
};

beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('someone else’s profile', () => {
  it('offers to add them, and never to edit them', async () => {
    await show(profile());
    expect(button('Add friend')).toBeTruthy();
    expect(button('Edit profile')).toBeFalsy();
    expect(text()).toContain('Mostly movies.');
  });

  it('sends the request to them', async () => {
    await show(profile());
    await click(button('Add friend'));
    expect(askFriend).toHaveBeenCalledWith('u1', 'u2');
  });

  it('shows how you line up with them, and no editing', async () => {
    const five = [1, 2, 3, 4, 5].map(mediaId => item({ mediaId }));
    fetchLibrary.mockResolvedValueOnce([...five.slice(0, 4), item({ mediaId: 5, rating: 1 })]);
    await show(profile({ items: five }));
    expect(text()).toContain('Taste match80%');
    expect(text()).toContain('You both loved4');
    expect(button(/New shelf/)).toBeFalsy();
    expect(host.querySelector('[aria-label^="Edit your review"]')).toBeNull();
  });

  it('says how many of their shelves are private, without showing them', async () => {
    await show(profile({ hiddenShelves: 1 }));
    await click([...host.querySelectorAll('[role="tab"]')][3]);
    expect(text()).toContain('1 private shelf isn’t shown.');
  });
});

describe('a private profile we are not friends with', () => {
  const locked = profile({
    header: { id: 'u2', username: 'noor', bio: 'Mostly movies.', photo: null, colour: null, isPublic: false, visibility: 'friends', blocked: false, muted: false },
    locked: true, items: [], reviews: [], favourites: []
  });

  it('shows the bouncer page and nothing of theirs', async () => {
    await show(locked);
    expect(text()).toContain('noor’s shelf is private');
    expect(text()).not.toContain('Mostly movies.');
    expect(button('Add friend')).toBeTruthy();
    // the three things a non-friend must not even see the shape of
    expect(host.querySelector('[role="tablist"]')).toBeNull();
    expect(text()).not.toContain('day streak');
    expect(text()).not.toContain('Top 4');
  });

  it('stops offering to add them once the request is in', async () => {
    await show({ ...locked, tie: 'sent' });
    expect(button('Add friend')).toBeFalsy();
    expect(button('Request sent')).toBeTruthy();
  });
});

describe('a friend', () => {
  const friend = profile({ tie: 'friends' });

  it('removes them with a window to take it back', async () => {
    vi.useFakeTimers();
    await show(friend);
    await click(button(/Remove friend/));
    expect(button('Add friend')).toBeTruthy();
    await click(button('Undo'));
    await act(async () => void vi.advanceTimersByTime(5000));
    expect(dropFriend).not.toHaveBeenCalled();
    await click(button(/Remove friend/));
    await act(async () => void vi.advanceTimersByTime(5000));
    expect(dropFriend).toHaveBeenCalledWith('u1', 'u2');
    vi.useRealTimers();
  });

  it('cancels a request still waiting with one click', async () => {
    await show(profile({ tie: 'sent' }));
    await click(button('Request sent'));
    expect(dropFriend).toHaveBeenCalledWith('u1', 'u2');
  });
});

describe('my own profile', () => {
  const mine = () => profile({ header: { id: 'u1', username: 'sam', bio: 'Stealth games.', photo: null, colour: null, isPublic: true, visibility: 'public', blocked: false, muted: false }, me: 'u1', mine: true });

  it('offers the editor and the three tabs', async () => {
    await show(mine(), 'sam');
    expect(button('Edit profile')).toBeTruthy();
    expect(button('Add friend')).toBeFalsy();
    expect(text()).toContain('On your list');
    const tabs = [...host.querySelectorAll('[role="tab"]')].map(t => t.textContent?.trim());
    expect(tabs).toEqual(['Diary 1', 'Reviews 1', 'Shelves 0']);
  });

  it('gives an empty account something to do', async () => {
    await show(profile({ ...mine(), items: [], reviews: [], favourites: [] }), 'sam');
    expect(text()).toContain('Your diary starts with the first thing you finish');
    expect(text()).toContain('It’s the first thing people see.');
    expect([...host.querySelectorAll('button')].filter(b => b.textContent === '+Pick one')).toHaveLength(4);
  });

  it('puts the year’s best at the top of the diary', async () => {
    await show(mine(), 'sam');
    expect(text()).toContain('Best of 2026');
    expect(text()).toContain('Item 1');
  });

  it('takes a favourite away at once, and Undo puts it back', async () => {
    await show(mine(), 'sam');
    await click(host.querySelector('[aria-label="Remove Item 1 from favourites"]')!);
    expect(saveFavourites).toHaveBeenLastCalledWith([]);
    await click(button('Undo'));
    expect(saveFavourites).toHaveBeenLastCalledWith([expect.objectContaining({ mediaId: 1, slot: 0 })]);
  });

  it('fills a free slot from your own shelves', async () => {
    await show(profile({ ...mine(), items: [item({ mediaId: 1 }), item({ mediaId: 2 })] }), 'sam');
    await click(button('+Pick one'));
    await click([...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent?.includes('Item 2')));
    expect(saveFavourites).toHaveBeenCalledWith([expect.objectContaining({ mediaId: 1 }), expect.objectContaining({ mediaId: 2, slot: 1 })]);
  });

  it('stands everything finished on the shelf as a spine', async () => {
    await show(profile({ ...mine(), items: [item({ mediaId: 1 }), item({ mediaId: 2, finishedAt: null })] }), 'sam');
    expect([...host.querySelectorAll('.spn')].map(b => b.getAttribute('aria-label'))).toEqual(['Item 1, game, 2 December', 'Item 2, game, no date']);
    expect(text()).toContain('Date unknown 1');
  });

  it('folds a long month behind +N more, and opens it', async () => {
    const many = Array.from({ length: 15 }, (_, i) => item({ mediaId: i + 1 }));
    await show(profile({ ...mine(), items: many }), 'sam');
    await click(button('Covers'));
    await click(host.querySelector('[aria-label="Show 4 more from December"]')!);
    expect(button('Show less')).toBeTruthy();
    expect(host.querySelector('[aria-label^="Show 4 more"]')).toBeNull();
    await click(button('Spines'));
  });

  it('deletes a review once the Undo has gone', async () => {
    vi.useFakeTimers();
    await show(mine(), 'sam');
    await click([...host.querySelectorAll('[role="tab"]')][1]);
    await click(button('Delete'));
    expect(text()).not.toContain('Ruined me');
    expect(deleteReview).not.toHaveBeenCalled();
    await act(async () => void vi.advanceTimersByTime(5000));
    expect(deleteReview).toHaveBeenCalledWith('u1', 1);
    vi.useRealTimers();
  });

  it('switches to the reviews it has', async () => {
    await show(mine(), 'sam');
    await click([...host.querySelectorAll('[role="tab"]')][1]);
    expect(text()).toContain('Ruined me in the best way.');
  });

  it('will not save a shelf with no name, and saves one with', async () => {
    await show(mine(), 'sam');
    await click([...host.querySelectorAll('[role="tab"]')][2]);
    await click(button(/New shelf/));
    await click(button('Save shelf'));
    expect(text()).toContain('Give the shelf a name.');
    expect(saveShelf).not.toHaveBeenCalled();
    await type(host.querySelector('input[placeholder="Shelf name"]') as HTMLInputElement, 'Comfort');
    await click(button('Save shelf'));
    expect(saveShelf).toHaveBeenCalledWith({ id: null, name: 'Comfort', description: '', private: false, items: [] });
  });

  it('will not save a username the rules refuse', async () => {
    await show(mine(), 'sam');
    await click(button('Edit profile'));
    const field = host.querySelector('input[aria-describedby="pf-name-msg"]') as HTMLInputElement;
    expect(field.value).toBe('sam');
    await type(field, 'x');
    expect(text()).toContain('At least 3 characters.');
    expect(button('Save')!.getAttribute('aria-disabled')).toBe('true');
    await click(button('Save'));
    expect(saveProfile).not.toHaveBeenCalled();
  });

  it('saves only what changed', async () => {
    await show(mine(), 'sam');
    await click(button('Edit profile'));
    const bio = host.querySelector('textarea') as HTMLTextAreaElement;
    await type(bio, 'New bio');
    await act(async () => void (host.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(saveProfile).toHaveBeenCalledWith('u1', { profile_bio: 'New bio' });
    expect(saveFavourites).not.toHaveBeenCalled();
    expect(text()).toContain('Profile saved');
  });
});

describe('the friends drawer', () => {
  const pal = (id: string, username: string) => ({ id, username, colour: null, photo: null, mutual: 0, tie: 'friends' as const });
  const withFriends = () =>
    profile({
      header: { id: 'u1', username: 'sam', bio: '', photo: null, colour: null, isPublic: true, visibility: 'public', blocked: false, muted: false },
      me: 'u1', mine: true, friends: [pal('a', 'ana'), pal('b', 'bo')], friendTotal: 2
    });

  it('opens from the Friends row, filters friends at once and searches everyone else', async () => {
    vi.useFakeTimers();
    await show(withFriends(), 'sam');
    await click(button(/^Friends/));
    expect(host.querySelector('[role="dialog"][aria-label="Friends"]')).toBeTruthy();
    await type(host.querySelector('input[placeholder="Search friends or find people"]') as HTMLInputElement, 'an');
    const drawer = host.querySelector('[role="dialog"]')!;
    expect(drawer.textContent).toContain('ana');
    expect(drawer.querySelectorAll('li')).toHaveLength(1);
    expect(findPeople).not.toHaveBeenCalled();
    await act(async () => void vi.advanceTimersByTime(500));
    expect(findPeople).toHaveBeenCalledWith('an');
    await click(button(/Add friend/));
    expect(askFriend).toHaveBeenCalledWith('u1', 'u9');
    vi.useRealTimers();
  });
});

describe('a handle nobody has', () => {
  it('says so instead of spinning', async () => {
    fetchProfile.mockRejectedValue(new NoSuchUser('ghost'));
    await at('/@ghost');
    expect(text()).toContain('This one’s not on the shelf');
  });

  it('does not treat a path that is not a handle as one', async () => {
    await at('/friends');
    expect(text()).toContain('This one’s not on the shelf');
    expect(fetchProfile).not.toHaveBeenCalled();
  });
});

describe('/profile', () => {
  it('resolves to the handle without fetching the profile twice', async () => {
    fetchProfile.mockResolvedValue(
      profile({ header: { id: 'u1', username: 'sam', bio: '', photo: null, colour: null, isPublic: true, visibility: 'public', blocked: false, muted: false }, me: 'u1', mine: true })
    );
    await at('/profile');
    expect(text()).toContain('sam');
    // the redirect to /@sam must not send the whole page back to the database
    expect(fetchProfile).toHaveBeenCalledTimes(1);
  });
});
