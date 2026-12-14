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
});

class NoSuchUser extends Error {}
const fetchProfile = vi.fn<(u: string | null) => Promise<Profile>>();
const dropFriend = vi.fn(async () => {});
const askFriend = vi.fn(async () => {});
const saveProfile = vi.fn(async () => {});
const saveFavourites = vi.fn(async () => {});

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
  nameFree: vi.fn(async (name: string) => name !== 'taken')
}));

// Both boot a Supabase client at import time, which needs a browser it has not got.
vi.mock('@/features/library/api', () => ({
  cachedLibrary: () => [],
  fetchLibrary: vi.fn(async () => []),
  errText: (_e: unknown, fallback: string) => fallback
}));
vi.mock('@/features/library/AddSheet', () => ({ default: () => null }));
vi.mock('@/app/layout/AppDock', () => ({ default: () => null }));

const { default: ProfilePage } = await import('./ProfilePage');

const item = (p: Partial<LibraryItem> & { mediaId: number }): LibraryItem => ({
  externalId: null, title: `Item ${p.mediaId}`, type: 'game', cover: null, year: '2020',
  status: STATUS.finished, favourited: false, rating: 4, addedAt: '2026-12-01T10:00:00Z',
  finishedAt: '2026-12-02T10:00:00Z', finishedPrecision: null, releaseDate: null,
  search: 'item', ratedAt: '2026-12-03T10:00:00Z', ...p
});

const profile = (p: Partial<Profile> = {}): Profile => ({
  header: { id: 'u2', username: 'noor', bio: 'Mostly movies.', photo: null, colour: 'lilac', isPublic: true },
  me: 'u1',
  mine: false,
  tie: 'none',
  locked: false,
  items: [item({ mediaId: 1 })],
  reviews: [{ mediaId: 1, rating: 5, body: 'Ruined me in the best way.', createdAt: '2026-12-04T10:00:00Z', title: 'Item 1', type: 'game', cover: null }],
  favourites: [{ kind: 'game', slot: 0, mediaId: 1, title: 'Item 1', cover: null }],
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

  it('names them in its own empty states', async () => {
    await show(profile({ items: [], reviews: [], favourites: [] }));
    expect(text()).toContain('@noor hasn’t rated or finished anything yet');
    expect(text()).toContain('@noor hasn’t picked any favourites yet');
    expect(button('Rate something')).toBeFalsy();
  });
});

describe('a private profile we are not friends with', () => {
  const locked = profile({
    header: { id: 'u2', username: 'noor', bio: 'Mostly movies.', photo: null, colour: null, isPublic: false },
    locked: true, items: [], reviews: [], favourites: []
  });

  it('shows the header, the lock and nothing else', async () => {
    await show(locked);
    expect(text()).toContain('noor');
    expect(text()).toContain('Mostly movies.');
    expect(text()).toContain('This profile is private');
    expect(button('Add friend')).toBeTruthy();
    // the three things a non-friend must not even see the shape of
    expect(host.querySelector('[role="tablist"]')).toBeNull();
    expect(text()).not.toContain('day streak');
    expect(text()).not.toContain('Top 4');
  });

  it('stops offering to add them once the request is in', async () => {
    await show({ ...locked, tie: 'sent' });
    expect(button('Add friend')).toBeFalsy();
    expect(text()).toContain('has your friend request');
  });
});

describe('a friend', () => {
  const friend = profile({ tie: 'friends' });

  it('says so, and asks before ending it', async () => {
    await show(friend);
    expect(text()).toContain('Friends');
    await click(button(/Friends/));
    await click(button('Remove friend'));
    expect(dropFriend).not.toHaveBeenCalled();
    expect(text()).toContain('Remove @noor?');
    await click(button('Yes, remove'));
    expect(dropFriend).toHaveBeenCalledWith('u1', 'u2');
  });

  it('lets a request still waiting be taken back without a second question', async () => {
    await show(profile({ tie: 'sent' }));
    await click(button(/Requested/));
    await click(button('Cancel request'));
    expect(dropFriend).toHaveBeenCalledWith('u1', 'u2');
  });
});

describe('my own profile', () => {
  const mine = () => profile({ header: { id: 'u1', username: 'sam', bio: 'Stealth games.', photo: null, colour: null, isPublic: true }, me: 'u1', mine: true });

  it('offers the editor and my own tabs', async () => {
    await show(mine(), 'sam');
    expect(button('Edit profile')).toBeTruthy();
    expect(button('Add friend')).toBeFalsy();
    const tabs = [...host.querySelectorAll('[role="tab"]')].map(t => t.textContent?.replace(/\s+/g, ' ').trim());
    expect(tabs).toEqual(['Activity', 'Reviews', 'Shelves']);
  });

  it('gives an empty account something to do', async () => {
    await show(profile({ ...mine(), items: [], reviews: [], favourites: [] }), 'sam');
    expect(text()).toContain('Nothing here yet');
    expect(button('Rate something')).toBeTruthy();
    // one invitation per medium, not twelve dashed boxes
    expect(host.querySelectorAll('[aria-label^="Pick a favourite"]')).toHaveLength(3);
  });

  it('offers one more slot each time a favourite lands, up to four', async () => {
    const four = [0, 1, 2, 3].map(slot => ({ kind: 'game' as const, slot, mediaId: slot + 1, title: `Pick ${slot}`, cover: null }));
    await show(profile({ ...mine(), favourites: four }), 'sam');
    // the games column is full, so only movies and books still invite one
    expect(host.querySelectorAll('[aria-label^="Pick a favourite"]')).toHaveLength(2);
    expect(host.querySelectorAll('[aria-label="Pick a favourite game"]')).toHaveLength(0);
  });

  it('switches to the reviews it has', async () => {
    await show(mine(), 'sam');
    await click([...host.querySelectorAll('[role="tab"]')][1]);
    expect(text()).toContain('Ruined me in the best way.');
  });

  it('opens a shelf where it was clicked, instead of leaving for the home', async () => {
    await show(mine(), 'sam');
    await click([...host.querySelectorAll('[role="tab"]')][2]);
    const covers = () => host.querySelectorAll('button[title="Item 1"]').length;
    // one already: the same item is in the Top 4 above
    expect(covers()).toBe(1);
    await click(button(/Finished/));
    expect(host.querySelector('[aria-expanded="true"]')).toBeTruthy();
    expect(covers()).toBe(2);
    await click(button('Close'));
    expect(covers()).toBe(1);
  });

  it('does not offer to open a shelf with nothing on it', async () => {
    await show(mine(), 'sam');
    await click([...host.querySelectorAll('[role="tab"]')][2]);
    expect((button(/Gave up/) as HTMLButtonElement).disabled).toBe(true);
  });

  it('will not save a username the rules refuse', async () => {
    await show(mine(), 'sam');
    await click(button('Edit profile'));
    const field = host.querySelector('input[type="text"]') as HTMLInputElement;
    expect(field.value).toBe('sam');
    await type(field, 'x');
    expect(text()).toContain('At least 3 characters');
    expect((button('Save changes') as HTMLButtonElement).disabled).toBe(true);
    expect(saveProfile).not.toHaveBeenCalled();
  });

  it('saves only what changed', async () => {
    await show(mine(), 'sam');
    await click(button('Edit profile'));
    const bio = host.querySelector('textarea') as HTMLTextAreaElement;
    await type(bio, 'New bio');
    await click(button('Save changes'));
    expect(saveProfile).toHaveBeenCalledWith('u1', { profile_bio: 'New bio' });
    // the Top 4 was not touched, so it is not rewritten
    expect(saveFavourites).not.toHaveBeenCalled();
    expect(text()).toContain('Profile updated');
  });
});

describe('a handle nobody has', () => {
  it('says so instead of spinning', async () => {
    fetchProfile.mockRejectedValue(new NoSuchUser('ghost'));
    await at('/@ghost');
    expect(text()).toContain('No such profile');
    expect(text()).toContain('@ghost');
  });

  it('does not treat a path that is not a handle as one', async () => {
    await at('/friends');
    expect(text()).toContain('Nothing here');
    expect(fetchProfile).not.toHaveBeenCalled();
  });
});

describe('/profile', () => {
  it('resolves to the handle without fetching the profile twice', async () => {
    fetchProfile.mockResolvedValue(
      profile({ header: { id: 'u1', username: 'sam', bio: '', photo: null, colour: null, isPublic: true }, me: 'u1', mine: true })
    );
    await at('/profile');
    expect(text()).toContain('sam');
    // the redirect to /@sam must not send the whole page back to the database
    expect(fetchProfile).toHaveBeenCalledTimes(1);
  });
});
