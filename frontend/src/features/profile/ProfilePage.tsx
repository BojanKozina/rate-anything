/**
 * Somebody's profile: /@handle, or /profile for your own.
 *
 * A sidebar (who they are) and a main column (favourites, then Diary, Reviews and
 * Shelves). Privacy is the database's: a locked profile's rows never come back.
 */
import { LINK } from '@/components/controls';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { HiddenRail } from '@/components/HiddenRail';
import { getPreviousRoute, routeLabel } from '@/lib/lastRoute';
import { PageLoader, Skeleton } from '@/components/Skeleton';
import { Gear, Lock } from '@/components/icons';
import { CORAL, EDGE } from '@/features/media/parts';
import { opensWith } from '@/features/library/menuTag';
import { deleteReview, errText, fetchLibrary, onLibraryChange } from '@/features/library/api';
import type { LibraryItem, MediaType } from '@/features/library/api';
import {
  NoSuchUser, acceptFriend, askFriend, cachedProfile, deleteShelf, dropFriend, fetchProfile, saveFavourites, saveProfile, saveShelf, uploadPhoto
} from './api';
import type { Fav, Header, Profile, ProfilePatch, Shelf } from './api';
import { diaryYears, overlap, sideStats } from './data';
import type { OwnReview } from './data';
import { STATUS } from '@/features/library/shelf';
import { PickPanel, useNameCheck } from './edit';
import { STAT, SideEditor, SideView, newDraft } from './sidebar';
import type { Draft } from './sidebar';
import { Diary, Favourites, Nothing, ROW6, ReviewList, Tile } from './main';
import { ShelfEditor, ShelfGrid, ShelfView } from './shelves';
import { openLeave } from '@/features/left/data';
import { ProfileShelves } from '@/features/addons/Shared';
import { FriendsDrawer, FriendsRow, useRequests } from './friends';
import type { ShelfDraft } from './shelves';
import { useAppStatus } from '@/lib/appStatus';
import { signOut } from '@/features/auth/signOut';
import { Forbidden, NotFound, ServerError } from '@/components/errors/pages';
import { Toast } from '@/features/notifications/parts';
import { mute, undoBlock, unblock, unmute, block as reblock } from './safety';
import { BlockDialog, NoEntry, ReportDialog } from './safetyUi';

type Tab = 'diary' | 'both' | 'reviews' | 'shelves';

const TOAST_MS = 4000;

/** The handle in the URL, so a direct link and the dock agree on the canonical case. */
const pathOf = (username: string) => `/@${username}`;

export default function ProfilePage() {
  // The @ stays in the path parameter; see the route's comment in router.tsx. A
  // handle without one is not a profile URL at all — this route is the app's
  // catch-all, so /anything-else lands here too. /profile is the exception: it
  // means mine, and `username_available` keeps anyone from taking that handle.
  const { handle } = useParams();
  const own = !handle || handle === 'profile';
  const stray = !own && !handle.startsWith('@');
  const username = own ? undefined : handle.slice(1);
  const navigate = useNavigate();
  const location = useLocation();
  /** The page this profile was opened from, named on the back rail. */
  const prev = getPreviousRoute();
  const explicitFrom = (location.state as { from?: string } | null)?.from ?? '';
  // Returning to your profile from a details or settings page should not point
  // the profile's own back rail back into that sub-page.
  const isSubPage =
    prev.startsWith('/games/') ||
    prev.startsWith('/movies/') ||
    prev.startsWith('/books/') ||
    prev.startsWith('/settings');
  const hasPrev = Boolean(prev && prev !== location.pathname && !isSubPage);
  const from = explicitFrom || (hasPrev ? routeLabel(prev) : '');

  // Painted from the last visit while the refresh is in flight, so coming back to
  // a profile shows it rather than the word "Loading".
  const [profile, setProfile] = useState<Profile | null>(() => cachedProfile(own ? null : username!));
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>(profile ? 'ready' : 'loading');
  const [picked, setTab] = useState<Tab>('diary');
  // your own profile has no "You both loved"
  const tab = picked === 'both' && (!profile || profile.mine) ? 'diary' : picked;
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [draft, setDraft] = useState<Draft | null>(null);
  /** The favourite slot being filled. */
  const [pick, setPick] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const isDev = useAppStatus()?.dev ?? false;
  /** One toast at a time; Undo wherever something changed. */
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const [safety, setSafety] = useState<'block' | 'report' | null>(null);
  /** The shelf open in the Shelves tab, and whether it is being edited. */
  const [shelfId, setShelfId] = useState<number | null>(null);
  const [shelfEdit, setShelfEdit] = useState<ShelfDraft | null>(null);
  const [drawer, setDrawer] = useState(
    () => Boolean((location.state as { friends?: boolean } | null)?.friends)
  );
  useEffect(() => {
    if ((location.state as { friends?: boolean } | null)?.friends) setDrawer(true);
  }, [location.state]);
  const friendsBtn = useRef<HTMLButtonElement>(null);
  /** Something being taken away: written once its Undo window has passed. */
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; run: () => void } | null>(null);

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const say = (text: string, undo?: () => void) => {
    setToast({ text, undo: undo && (() => { setToast(null); clearTimeout(timer.current); undo(); }) });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), TOAST_MS);
  };
  // leaving inside the Undo window is not an undo
  const flush = () => {
    const was = pending.current;
    pending.current = null;
    if (was) {
      clearTimeout(was.timer);
      was.run();
    }
  };
  useEffect(() => flush, []);
  /** Nothing is written until the toast is gone: Undo calls the whole thing off. */
  const later = (text: string, run: () => void, undo: () => void) => {
    flush();
    pending.current = { timer: setTimeout(flush, TOAST_MS), run };
    say(text, () => {
      if (pending.current) clearTimeout(pending.current.timer);
      pending.current = null;
      undo();
    });
  };

  // the handle the newest load is for: an older answer arriving late is dropped
  const asked = useRef(username);
  useEffect(() => {
    asked.current = username;
  }, [username]);

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setState('loading');
      if (stray) return setState('missing');
      try {
        const next = await fetchProfile(username ?? null);
        if (asked.current !== username) return;
        setProfile(next);
        setState('ready');
        // /profile, and a handle typed in the wrong case, both land on the real one
        if (next.header.username !== username) navigate(pathOf(next.header.username), { replace: true, state: location.state });
        return true;
      } catch (e) {
        if (asked.current !== username) return;
        if (e instanceof NoSuchUser) return setState('missing');
        setState('error');
        return false;
      }
    },
    [username, stray, navigate, location.state]
  );

  // Whether this mount has asked the server yet. A profile painted out of the
  // cache still needs refreshing once; the guard below is only about not asking
  // twice for the same person.
  const fetched = useRef(false);

  useEffect(() => {
    // /profile resolves to a handle and replaces the URL, which changes `username`
    // and would otherwise run the whole fetch a second time. The profile already in
    // hand is that fetch's answer — and it is the answer one render before the new
    // URL arrives, which is why `own` is checked rather than the handle.
    if (fetched.current && profile && (own ? profile.mine : profile.header.username === username)) return;
    fetched.current = true;
    // Another person's profile on screen is not "something already there": the same
    // page serves /@a, /@b and /profile, and their buttons would act on the wrong person.
    const other = profile && (own ? !profile.mine : profile.header.username.toLowerCase() !== username!.toLowerCase());
    if (other) {
      // an Undo about the last person has no place on this one's page
      flush();
      clearTimeout(timer.current);
      setToast(null);
      const held = cachedProfile(own ? null : username!);
      setProfile(held);
      setTab('diary');
      setDraft(null);
      setPick(null);
      setShelfId(null);
      setShelfEdit(null);
      void load(!!held);
      return;
    }
    // quiet when something is already on screen: a refresh must not blank the page
    void load(!!profile);
  }, [load, profile, own, username]);

  // Refresh the user's own profile whenever they add/rate/remove something from search or widgets.
  useEffect(() => {
    if (!profile?.mine) return;
    return onLibraryChange(() => {
      void load(true);
    });
  }, [profile?.mine, load]);

  const ready = Boolean(profile);
  // Refresh profile counts immediately when a friend request is accepted/removed (e.g. from Notifications).
  useEffect(() => {
    if (!ready) return;
    const onFriends = () => void load(true);
    window.addEventListener('ra-friends-changed', onFriends);
    return () => window.removeEventListener('ra-friends-changed', onFriends);
  }, [ready, load]);

  // Escape leaves the profile editor, as Cancel does; a picker or menu on top gets it first.
  useEffect(() => {
    if (!draft) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || pick !== null || e.defaultPrevented) return;
      setDraft(null);
      setSaveError('');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [draft, pick]);

  const header = profile?.header;
  const check = useNameCheck(draft?.username ?? '', header?.username ?? '');
  const open = (type: MediaType, mediaId: number) =>
    navigate(`/${type}s/${mediaId}`, { state: { profile: header?.username } });
  const years = useMemo(() => (profile ? diaryYears(profile.items) : []), [profile]);
  // how you line up with someone else, out of your own library
  const [ours, setOurs] = useState<LibraryItem[]>([]);
  const meId = profile && !profile.mine && !profile.locked ? profile.me : '';
  useEffect(() => {
    if (!meId) return;
    let live = true;
    fetchLibrary(meId).then(l => live && setOurs(l)).catch(() => {});
    return () => {
      live = false;
    };
  }, [meId]);
  const both = useMemo(() => (profile && !profile.mine ? overlap(ours, profile.items) : null), [profile, ours]);
  const stats = useMemo(() => (profile ? sideStats(profile.items, both) : []), [profile, both]);
  const requests = useRequests(!!profile?.mine);

  // the rail is real in every state, so there is always a way out
  const rail = <HiddenRail label={from ? `Back to ${from}` : 'Back to home'} onBack={() => (from ? navigate(-1) : navigate('/home'))} />;
  if (state === 'loading') {
    return (
      <>
        {rail}
        <PageLoader loading skeleton={<ProfileSkeleton />} onTimeout={() => setState('error')} />
      </>
    );
  }
  if (state === 'missing') return <NotFound />;
  if (state === 'error' || !profile || !header) return <ServerError onRetry={async () => !!(await load(true))} />;

  const { mine, tie, locked, items, reviews, favourites, shelves, hiddenShelves } = profile;

  if (locked && !mine && !header.blocked && (tie === 'none' || tie === 'sent')) {
    return (
      <Forbidden
        who={{ username: header.username, colour: header.colour }}
        pending={tie === 'sent'}
        onAdd={() => askFriend(profile.me, header.id)}
      />
    );
  }

  const who = { id: header.id, username: header.username, colour: header.colour, photo: header.photo };
  const fail = (e: unknown) => say(errText(e, 'That did not work.'));
  const patchHeader = (h: Partial<Header>) => setProfile(p => (p ? { ...p, header: { ...p.header, ...h } } : p));

  // -------------------------------------------------------- mute, block, report

  const toggleMute = async () => {
    const was = header.muted;
    patchHeader({ muted: !was });
    try {
      await (was ? unmute : mute)(header.id);
      say(`${header.username} ${was ? 'unmuted' : 'muted'}`, () => void (was ? mute : unmute)(header.id).then(() => load(true)).catch(fail));
    } catch (e) {
      patchHeader({ muted: was });
      fail(e);
    }
  };
  const blocked = () => {
    setSafety(null);
    void load(true);
    say(`${header.username} blocked`, () => void undoBlock(header.id).then(() => load(true)).catch(fail));
  };
  const lift = async () => {
    try {
      await unblock(header.id);
      await load(true);
      say(`${header.username} unblocked. You’re not friends anymore.`, () => void reblock(header.id).then(() => load(true)).catch(fail));
    } catch (e) {
      fail(e);
    }
  };

  // ------------------------------------------------------------- friendship

  const friendAction = async (run: (me: string) => Promise<void>, msg: string) => {
    setBusy(true);
    try {
      await run(profile.me);
      say(msg);
      await load(true);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const removeFriend = () => {
    setProfile(p => (p ? { ...p, tie: 'none' } : p));
    later(
      `${header.username} removed`,
      () => void dropFriend(profile.me, header.id).then(() => load(true)).catch(fail),
      () => setProfile(p => (p ? { ...p, tie: 'friends' } : p))
    );
  };

  const friendButton = () => {
    if (header.blocked) return <button type="button" onClick={() => void lift()} className={EDGE}>Unblock</button>;
    const main =
      tie === 'friends' ? (
        <button type="button" aria-label="Friends. Press to remove" onClick={removeFriend} className={`${EDGE} group border-mint/60 text-mint hover:border-coral! hover:text-coral-soft focus-visible:border-coral focus-visible:text-coral-soft`}>
          <span className="group-hover:hidden group-focus-visible:hidden">✓ Friends</span>
          <span className="hidden group-hover:inline group-focus-visible:inline">Remove friend</span>
        </button>
      ) : tie === 'received' ? (
        <button type="button" disabled={busy} onClick={() => void friendAction(m => acceptFriend(m, header.id), `You and ${header.username} are friends`)} className={CORAL}>Accept request</button>
      ) : tie === 'sent' ? (
        <button type="button" disabled={busy} onClick={() => void friendAction(m => dropFriend(m, header.id), 'Request cancelled')} className={EDGE}>Request sent</button>
      ) : (
        <button type="button" disabled={busy} onClick={() => void friendAction(m => askFriend(m, header.id), `Friend request sent to ${header.username}`)} className={CORAL}>Add friend</button>
      );
    return (
      <>
        {tie === 'friends' && <button type="button" onClick={() => openLeave({ friend: { id: header.id, username: header.username } })} className={EDGE}>Leave something</button>}
        {main}
        <div className="flex gap-5">
          <button type="button" onClick={() => setSafety('report')} className={LINK}>Report</button>
          <button type="button" onClick={() => void toggleMute()} className={LINK}>{header.muted ? 'Unmute' : 'Mute'}</button>
          <button type="button" onClick={() => setSafety('block')} className={LINK}>Block</button>
        </div>
      </>
    );
  };

  // --------------------------------------------------------- editing the profile

  const startEdit = () => {
    setDraft(newDraft(header));
    setSaveError('');
  };

  const save = async () => {
    if (!draft || !check.ok) return;
    setBusy(true);
    setSaveError('');
    const before = header;
    try {
      const photo = draft.file ? await uploadPhoto(header.id, draft.file) : draft.photo;
      const patch: ProfilePatch = {};
      if (draft.username !== header.username) patch.username = draft.username;
      if (draft.bio !== header.bio) patch.profile_bio = draft.bio;
      if (draft.visibility !== header.visibility) patch.visibility = draft.visibility;
      if (draft.colour !== header.colour) patch.avatar_color = draft.colour;
      if (photo !== header.photo) patch.profile_image_url = photo;
      await saveProfile(header.id, patch);
      const d = draft;
      setDraft(null);
      setProfile(p => p && {
        ...p,
        header: { ...p.header, username: d.username, bio: d.bio, visibility: d.visibility, isPublic: d.visibility === 'public', colour: d.colour, photo }
      });
      say('Profile saved', () => {
        const back: ProfilePatch = {
          username: before.username, profile_bio: before.bio, visibility: before.visibility,
          avatar_color: before.colour, profile_image_url: before.photo
        };
        void saveProfile(header.id, back)
          .then(() => {
            if (back.username !== d.username) navigate(pathOf(back.username!), { replace: true });
            return load(true);
          })
          .catch(fail);
      });
      if (patch.username) navigate(pathOf(d.username), { replace: true });
    } catch (e) {
      const msg = errText(e, 'Could not save your profile.');
      setSaveError(/duplicate|23505/i.test(msg) ? `@${draft.username} is taken.` : msg);
    } finally {
      setBusy(false);
    }
  };

  /** Favourites are one row of four; slots close up when one goes. Saved as they change. */
  const setFavs = async (next: Fav[], text?: string) => {
    const was = favourites;
    const now = next.map((f, i) => ({ ...f, slot: i }));
    const show = (favs: Fav[]) => setProfile(p => (p ? { ...p, favourites: favs } : p));
    show(now);
    try {
      await saveFavourites(now);
      if (text) say(text, () => void setFavs(was));
    } catch (e) {
      show(was);
      fail(e);
    }
  };

  const dropReview = (r: OwnReview) => {
    const show = (list: OwnReview[]) => setProfile(p => (p ? { ...p, reviews: list } : p));
    show(reviews.filter(x => x !== r));
    later(`Your review of ${r.title} was deleted`, () => void deleteReview(profile.me, r.mediaId).then(gone => { if (!gone) void load(true); }).catch(e => { fail(e); void load(true); }), () => show(reviews));
  };

  // ------------------------------------------------------------------ shelves

  const openShelf = shelves.find(s => s.id === shelfId) ?? null;
  const saveShelfDraft = async (d: ShelfDraft) => {
    const prev = shelves.find(s => s.id === d.id) ?? null;
    const id = await saveShelf({ ...d, items: d.items.map(i => i.mediaId) });
    setShelfEdit(null);
    setShelfId(id);
    await load(true);
    say(prev ? 'Shelf saved' : 'Shelf created', () => {
      const undo = prev
        ? saveShelf({ ...prev, items: prev.items.map(i => i.mediaId) })
        : deleteShelf(id).then(() => setShelfId(null));
      void undo.then(() => load(true)).catch(fail);
    });
  };
  const removeShelf = async (s: Shelf) => {
    try {
      await deleteShelf(s.id);
      setShelfEdit(null);
      setShelfId(null);
      await load(true);
      say('Shelf deleted', () =>
        void saveShelf({ ...s, id: null, items: s.items.map(i => i.mediaId) }).then(id => { setShelfId(id); return load(true); }).catch(fail));
    } catch (e) {
      fail(e);
    }
  };
  const tabs: [Tab, string, number][] = [
    ['diary', 'Diary', items.filter(i => i.status === STATUS.finished).length],
    ...(both ? [['both', 'You both loved', both.loved.length] as [Tab, string, number]] : []),
    ['reviews', 'Reviews', reviews.length],
    ['shelves', 'Shelves', shelves.length]
  ];
  const shelfPanel = () => {
    const editing = shelfEdit ?? (mine ? openShelf : null);
    const back = () => { setShelfEdit(null); setShelfId(null); };
    if (editing) {
      return (
        <ShelfEditor
          key={editing.id ?? 'new'}
          start={editing}
          library={items}
          onBack={back}
          onOpen={open}
          onSave={async d => {
            try {
              await saveShelfDraft(d);
            } catch (e) {
              throw new Error(errText(e, 'Could not save the shelf.'));
            }
          }}
          onDelete={() => openShelf && void removeShelf(openShelf)}
        />
      );
    }
    if (openShelf) return <ShelfView shelf={openShelf} onBack={back} onOpen={open} />;
    return (
      <ShelfGrid
        shelves={shelves}
        mine={mine}
        username={header.username}
        hidden={hiddenShelves}
        onOpen={s => setShelfId(s.id)}
        onNew={() => setShelfEdit({ id: null, name: '', description: '', private: false, items: [] })}
      />
    );
  };

  // --------------------------------------------------------------------- page

  return (
    <>
    {rail}
    <PageLoader loading={false} skeleton={<ProfileSkeleton />}>
    <Frame>
      <aside className={SIDE}>
        {draft ? (
          <SideEditor
            who={header}
            draft={draft}
            set={patch => setDraft(d => (d ? { ...d, ...patch } : d))}
            check={check}
            busy={busy}
            error={saveError}
            onCancel={() => { setDraft(null); setSaveError(''); }}
            onSave={() => void save()}
          />
        ) : (
          <SideView
            header={header}
            mine={mine}
            stats={locked || header.blocked ? [] : stats}
            action={mine ? (
              <div className="flex gap-2.5">
                <button type="button" onClick={startEdit} className={`${EDGE} flex-1`}>Edit profile</button>
                <button type="button" aria-label="Settings" onClick={() => navigate('/settings/account', { state: { from: 'profile' } })} className={`${EDGE} flex w-10 shrink-0 items-center justify-center px-0!`}><Gear size={19} /></button>
              </div>
            ) : friendButton()}
            after={!locked && !header.blocked && (
              <>
                <FriendsRow faces={profile.friends} total={profile.friendTotal} news={requests.length > 0} open={drawer} onOpen={() => setDrawer(true)} trigger={friendsBtn} />
                {mine && isDev && <button type="button" onClick={() => navigate('/dev')} className={`${STAT} cursor-pointer border-0! hover:text-ink`}>Dev Console<b aria-hidden>›</b></button>}
              </>
            )}
          />
        )}
        {!draft && mine && (
          <div className="mt-auto pt-4">
            <button type="button" onClick={() => void signOut().then(() => navigate('/'))} className={`${LINK} py-1`}>Log out</button>
          </div>
        )}
      </aside>

      <div {...opensWith({ profile: header.username })} className={MAIN}>
        {header.muted && !header.blocked && (
          <div className="mb-8 flex items-center gap-3 rounded-card bg-panel px-5 py-3.5 text-[15px] text-ink/78">
            <span className="flex-1">Muted. Their activity won’t show in your feed or notifications.</span>
            <button type="button" onClick={() => void toggleMute()} className={LINK}>Unmute</button>
          </div>
        )}
        {header.blocked ? (
          <div className="flex flex-col items-start gap-3 py-16">
            <span className="text-ink/45"><NoEntry size={40} /></span>
            <Nothing title={`You blocked ${header.username}`}>To them, your profile looks like it doesn’t exist.</Nothing>
          </div>
        ) : locked ? (
          <div className="flex flex-col items-start gap-3 py-16">
            <Lock size={26} />
            <Nothing title="This profile is private">{header.username} asked you to be friends. Accept to see their diary, reviews and shelves.</Nothing>
          </div>
        ) : (
          <>
            <Favourites favs={favourites} mine={mine} onOpen={open} onPick={setPick}
                        onRemove={slot => void setFavs(favourites.filter(f => f.slot !== slot), 'Removed from your favourites')} />
            <ProfileShelves key={header.id} who={header} mine={mine} onlyMe={mine && header.visibility === 'private'} />
            <div role="tablist" aria-label="Profile sections" className="flex gap-8 border-b border-ink/12">
              {tabs.map(([id, label, n]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id}
                        onClick={() => { setTab(id); setShelfId(null); setShelfEdit(null); }}
                        className={`-mb-px h-12.5 cursor-pointer border-b-3 text-[18px] font-bold transition-colors ${tab === id ? 'border-coral text-ink' : 'border-transparent text-ink/62 hover:text-ink'}`}>
                  {label} <span className="ml-[3px] text-[15px] text-ink/50 tabular-nums">{n}</span>
                </button>
              ))}
            </div>
            {tab === 'diary' && <Diary items={items} reviews={reviews} year={year} years={years} onYear={setYear} onOpen={open} mine={mine} username={header.username} />}
            {tab === 'both' && both && (both.loved.length
              ? <div className={`${ROW6} pt-7.5`}>{both.loved.map(i => <Tile key={i.mediaId} item={i} sub={`★ ${i.rating}`} onOpen={open} />)}</div>
              : <Nothing title="Nothing in common yet">When you both rate something 4 stars or more, it shows up here.</Nothing>)}
            {tab === 'reviews' && (
              <ReviewList reviews={reviews} onOpen={open} mine={mine} username={header.username} onDelete={dropReview}
                          onEdit={r => navigate(`/${r.type}s/${r.mediaId}`, { state: { profile: header.username, write: Date.now() } })} />
            )}
            {tab === 'shelves' && shelfPanel()}
          </>
        )}
      </div>

      {pick !== null && (
        <PickPanel
          heading="Pick a favourite"
          items={items.filter(i => !favourites.some(f => f.mediaId === i.mediaId))}
          onClose={() => setPick(null)}
          onPick={i => {
            const fav = { kind: i.type, slot: pick, mediaId: i.mediaId, title: i.title, cover: i.cover };
            void setFavs(pick < favourites.length ? favourites.map((f, n) => (n === pick ? fav : f)) : [...favourites, fav]);
            setPick(null);
          }}
        />
      )}

      {safety === 'block' && <BlockDialog who={who} friends={tie === 'friends'} onClose={() => setSafety(null)} onDone={blocked} />}
      {safety === 'report' && (
        <ReportDialog who={who} blocked={header.blocked} onClose={() => { setSafety(null); void load(true); }} onBlocked={() => void load(true)} />
      )}
      {drawer && (
        <FriendsDrawer
          owner={{ id: header.id, username: header.username }}
          mine={mine}
          me={profile.me}
          first={profile.friends}
          total={profile.friendTotal}
          requests={requests}
          onClose={() => setDrawer(false)}
          onChanged={() => void load(true)}
          say={say}
        />
      )}
      {toast && <Toast text={toast.text} onUndo={toast.undo} ms={TOAST_MS} onClose={() => setToast(null)} />}

    </Frame>
    </PageLoader>
    </>
  );
}

const SIDE =
  'sticky top-0 flex h-[calc(100vh-28px-var(--bar-h))] flex-col gap-4 overflow-y-auto border-r border-ink/9 pb-6 pl-11.5 pr-8.5 pt-9 [scrollbar-width:none]! *:shrink-0 max-[1180px]:pb-5 max-[1180px]:pl-9 max-[1180px]:pr-5 max-[1180px]:pt-7';
const MAIN = 'min-w-0 max-w-430 px-13 pb-35 pt-9 [overflow-anchor:none] max-[1180px]:px-7 max-[1180px]:pb-20 max-[1180px]:pt-7';

/** The profile's layout in grey blocks: sidebar, favourites, tabs, the shelf. */
function ProfileSkeleton() {
  let n = 0;
  const d = () => n++ * 0.04;
  return (
    <Frame>
      <aside className={SIDE}>
        <Skeleton variant="circle" w={116} delay={d()} />
        <Skeleton h={26} w={150} delay={d()} />
        <Skeleton variant="text" w="90%" delay={d()} />
        <Skeleton variant="text" w="70%" delay={d()} />
        <Skeleton h={40} w="100%" r={8} delay={d()} />
        <div className="flex flex-col">
          {[0, 1, 2, 3, 4].map(i => (
            <div key={i} className={`${STAT} justify-between`}><Skeleton variant="text" w={80} delay={d()} /><Skeleton variant="text" w={36} delay={d()} /></div>
          ))}
        </div>
      </aside>
      <div className={MAIN}>
        <Skeleton h={22} w={120} delay={d()} />
        <div className="mb-10 mt-4 grid grid-cols-[repeat(4,minmax(0,186px))] gap-5">
          {[0, 1, 2, 3].map(i => <Skeleton key={i} variant="cover" r={6} delay={d()} />)}
        </div>
        <div className="flex gap-8 border-b border-ink/12 pb-4">{[70, 90, 80].map(w => <Skeleton key={w} h={18} w={w} delay={d()} />)}</div>
        <div className="mt-20 rounded-panel bg-panel p-4.5"><Skeleton w={96} variant="cover" r={6} delay={d()} /></div>
      </div>
    </Frame>
  );
}

/** The page: the sidebar, which stays put, and the main column. */
const Frame = ({ children }: { children: React.ReactNode }) => (
  <div className="grid min-h-full w-full grid-cols-[320px_minmax(0,1fr)] bg-ground text-ink max-[1180px]:grid-cols-[240px_minmax(0,1fr)]">{children}</div>
);
