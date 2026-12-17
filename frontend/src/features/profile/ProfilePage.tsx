/**
 * Somebody's profile: /@handle, or /profile for your own.
 *
 * A sidebar (who they are) and a main column (favourites, then Diary, Reviews and
 * Shelves). Privacy is the database's: a locked profile's rows never come back.
 */
import { useBadge } from '@/features/notifications/api';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { HiddenRail } from '@/components/HiddenRail';
import { getPreviousRoute, routeLabel } from '@/lib/lastRoute';
import { PageLoader, Skeleton } from '@/components/Skeleton';
import AppDock from '@/app/layout/AppDock';
import { Check, ChevronDown, Clock, Lock, Share as ShareIcon, UserPlus } from '@/components/icons';
import { useMenu } from '@/components/overlay';
import { openAdd } from '@/app/layout/LiquidAdd';
import { errText, onLibraryChange } from '@/features/library/api';
import type { MediaType } from '@/features/library/api';
import {
  NoSuchUser, acceptFriend, askFriend, cachedProfile, deleteShelf, dropFriend, fetchProfile, saveFavourites, saveProfile, saveShelf, uploadPhoto
} from './api';
import type { Fav, Header, Profile, ProfilePatch, Shelf } from './api';
import { diaryYears, sideStats, swatchOf } from './data';
import { PickPanel, useNameCheck } from './edit';
import { EditButton, SettingsButton, OUTLINE, CORAL_BTN, SideEditor, SideView, newDraft, sameFavs } from './sidebar';
import type { Draft } from './sidebar';
import { Diary, Favourites, ReviewList } from './main';
import { ShelfEditor, ShelfGrid, ShelfView } from './shelves';
import { FriendsDrawer, FriendsRow } from './friends';
import type { ShelfDraft } from './shelves';
import { SharePanel } from './share';
import { useAppStatus } from '@/lib/appStatus';
import { signOut } from '@/features/auth/signOut';
import { Forbidden, NotFound, ServerError } from '@/components/errors/pages';
import { Toast } from '@/features/notifications/parts';
import { mute, undoBlock, unblock, unmute, block as reblock } from './safety';
import { BlockDialog, MoreMenu, NoEntry, ReportDialog } from './safetyUi';

type Tab = 'diary' | 'reviews' | 'shelves';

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
  const badge = useBadge();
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
  const [tab, setTab] = useState<Tab>('diary');
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [share, setShare] = useState(false);
  const isDev = useAppStatus()?.dev ?? false;
  const [friendMenu, setFriendMenu] = useState(false);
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
  /** A friendship being removed: written once its Undo window has passed. */
  const unfriend = useRef<{ timer: ReturnType<typeof setTimeout>; run: () => void } | null>(null);

  const shareBtn = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const say = (text: string, undo?: () => void) => {
    setToast({ text, undo: undo && (() => { setToast(null); clearTimeout(timer.current); undo(); }) });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), TOAST_MS);
  };
  // leaving inside the Undo window is not an undo
  useEffect(() => () => { if (unfriend.current) { clearTimeout(unfriend.current.timer); unfriend.current.run(); } }, []);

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
    // page serves /@a and /@b, and their buttons would act on the wrong person.
    const other = !own && profile && profile.header.username.toLowerCase() !== username!.toLowerCase();
    if (other) {
      const held = cachedProfile(username!);
      setProfile(held);
      setTab('diary');
      setDraft(null);
      setPick(false);
      setFriendMenu(false);
      setShelfId(null);
      setShelfEdit(null);
      void load(!!held);
      return;
    }
    // quiet when something is already on screen: a refresh must not blank the page
    void load(!!profile);
  }, [load, profile, own, username]);

  // Refresh the user's own profile whenever they add/rate/remove something via LiquidAdd or widgets.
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
      if (e.key !== 'Escape' || pick || e.defaultPrevented) return;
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
  const stats = useMemo(() => (profile ? sideStats(profile.items, profile.mine) : []), [profile]);

  // the rail and the dock are real in every state, so there is always a way out
  const rail = <HiddenRail label={from ? `Back to ${from}` : 'Back to home'} onBack={() => (from ? navigate(-1) : navigate('/home'))} />;
  const dock = (here?: 'profile') => (
    <div className="pointer-events-none fixed inset-0 z-40 [&>*]:pointer-events-auto">
      <AppDock onHome={() => navigate('/home')} onProfile={() => navigate('/profile')} notifications={badge} here={here} />
    </div>
  );
  if (state === 'loading') {
    return (
      <>
        {rail}
        <PageLoader loading skeleton={<ProfileSkeleton />} onTimeout={() => setState('error')} />
        {dock(own ? 'profile' : undefined)}
      </>
    );
  }
  if (state === 'missing') return <NotFound />;
  if (state === 'error' || !profile || !header) return <ServerError onRetry={async () => !!(await load(true))} />;

  const { mine, tie, locked, items, reviews, favourites, shelves, hiddenShelves } = profile;

  if (locked && !mine && !header.blocked && (tie === 'none' || tie === 'sent')) {
    return (
      <Forbidden
        who={{ username: header.username, colour: swatchOf(header.username, header.colour)[2] }}
        pending={tie === 'sent'}
        onAdd={() => askFriend(profile.me, header.id)}
      />
    );
  }

  const favs = draft ? draft.favs : favourites;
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
  /** Nothing is written until the toast is gone: Undo calls the whole thing off. */
  const removeFriend = () => {
    setFriendMenu(false);
    setProfile(p => (p ? { ...p, tie: 'none' } : p));
    const run = () => void dropFriend(profile.me, header.id).then(() => load(true)).catch(fail);
    const timer = setTimeout(() => { unfriend.current = null; run(); }, TOAST_MS);
    unfriend.current = { timer, run };
    say(`You and ${header.username} aren’t friends anymore`, () => {
      clearTimeout(timer);
      unfriend.current = null;
      setProfile(p => (p ? { ...p, tie: 'friends' } : p));
    });
  };

  const friendButton = () => {
    if (header.blocked) return <button type="button" onClick={() => void lift()} className={`${OUTLINE} w-full`}>Unblock</button>;
    if (tie === 'friends') {
      return (
        <FriendsMenu
          who={header.username}
          muted={header.muted}
          open={friendMenu}
          setOpen={setFriendMenu}
          onRemove={removeFriend}
          onMute={() => { setFriendMenu(false); void toggleMute(); }}
          onReport={() => { setFriendMenu(false); setSafety('report'); }}
          onBlock={() => { setFriendMenu(false); setSafety('block'); }}
        />
      );
    }
    const main =
      tie === 'received' ? (
        <button type="button" disabled={busy} onClick={() => void friendAction(m => acceptFriend(m, header.id), `You and ${header.username} are now friends`)} className={`${CORAL_BTN} flex-1`}>
          <Check size={15} /> Accept request
        </button>
      ) : tie === 'sent' ? (
        <button type="button" disabled={busy} onClick={() => void friendAction(m => dropFriend(m, header.id), 'Request cancelled')} className={`${OUTLINE} flex-1`}>
          <Clock size={14} /> Request sent
        </button>
      ) : (
        <button type="button" disabled={busy} onClick={() => void friendAction(m => askFriend(m, header.id), `Friend request sent to ${header.username}`)} className={`${CORAL_BTN} flex-1`}>
          <UserPlus size={15} /> Add friend
        </button>
      );
    return (
      <div className="flex gap-2">
        {main}
        <MoreMenu who={who} muted={header.muted} onMute={() => void toggleMute()} onReport={() => setSafety('report')} onBlock={() => setSafety('block')} />
      </div>
    );
  };

  // --------------------------------------------------------- editing the profile

  const startEdit = () => {
    setDraft(newDraft(header, favourites));
    setSaveError('');
    setShare(false);
  };

  const save = async () => {
    if (!draft || !check.ok) return;
    setBusy(true);
    setSaveError('');
    const before = { header, favourites };
    try {
      const photo = draft.file ? await uploadPhoto(header.id, draft.file) : draft.photo;
      const patch: ProfilePatch = {};
      if (draft.username !== header.username) patch.username = draft.username;
      if (draft.bio !== header.bio) patch.profile_bio = draft.bio;
      if (draft.visibility !== header.visibility) patch.visibility = draft.visibility;
      if (draft.colour !== header.colour) patch.avatar_color = draft.colour;
      if (photo !== header.photo) patch.profile_image_url = photo;
      await saveProfile(header.id, patch);
      if (!sameFavs(draft.favs, favourites)) await saveFavourites(draft.favs);
      const d = draft;
      setDraft(null);
      setProfile(p => p && {
        ...p,
        header: { ...p.header, username: d.username, bio: d.bio, visibility: d.visibility, isPublic: d.visibility === 'public', colour: d.colour, photo },
        favourites: d.favs
      });
      say('Profile saved', () => {
        const back: ProfilePatch = {
          username: before.header.username, profile_bio: before.header.bio, visibility: before.header.visibility,
          avatar_color: before.header.colour, profile_image_url: before.header.photo
        };
        void saveProfile(header.id, back)
          .then(() => saveFavourites(before.favourites))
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

  /** Favourites are one row of four; slots close up when one goes. */
  const setFavs = (next: Fav[]) => setDraft(d => (d ? { ...d, favs: next.map((f, i) => ({ ...f, slot: i })) } : d));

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
  // only your own shelves are edited, so the + Add list is your own library
  const library = items;

  const tabs: [Tab, string][] = [['diary', 'Diary'], ['reviews', 'Reviews'], ['shelves', 'Shelves']];
  const shelfPanel = () => {
    if (shelfEdit) {
      return (
        <ShelfEditor
          start={shelfEdit}
          library={library}
          onCancel={() => setShelfEdit(null)}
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
    if (openShelf) {
      return (
        <ShelfView
          shelf={openShelf}
          mine={mine}
          onBack={() => setShelfId(null)}
          onOpen={open}
          onEdit={() => setShelfEdit({ ...openShelf })}
        />
      );
    }
    return (
      <ShelfGrid
        shelves={shelves}
        mine={mine}
        hidden={hiddenShelves}
        onOpen={s => setShelfId(s.id)}
        onNew={seed => setShelfEdit({ id: null, name: seed?.name ?? '', description: seed?.description ?? '', private: false, items: [] })}
      />
    );
  };

  // --------------------------------------------------------------------- page

  return (
    <>
    {rail}
    <PageLoader loading={false} skeleton={<ProfileSkeleton />}>
    <Frame>
      <aside className="flex flex-col gap-6 border-r border-white/7 pl-12.5 pr-7 pb-36 pt-9">
        {draft ? (
          <>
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
          </>
        ) : (
          <SideView
            header={header}
            stats={locked || header.blocked ? [] : stats}
            action={mine ? (
              <div className="flex gap-2">
                <EditButton onClick={startEdit} />
                <SettingsButton onClick={() => navigate('/settings/account', { state: { from: 'profile' } })} />
              </div>
            ) : friendButton()}
            after={!locked && !header.blocked && (
              <>
                <FriendsRow faces={profile.friends} total={profile.friendTotal} open={drawer} onOpen={() => setDrawer(true)} trigger={friendsBtn} />
                {mine && isDev && (
                  <button type="button" onClick={() => navigate('/dev')}
                          className="-mx-2 flex h-9 cursor-pointer items-center justify-between rounded-md px-2 text-[14px] font-bold text-white/60 hover:bg-white/6 hover:text-white focus-visible:outline-2 focus-visible:outline-white">
                    Dev Console <span aria-hidden>›</span>
                  </button>
                )}
              </>
            )}
          />
        )}
        {!draft && (
          <div className="relative mt-auto flex gap-1.5">
            <button ref={shareBtn} type="button" aria-haspopup="dialog" aria-expanded={share} onClick={() => setShare(s => !s)}
                    className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[13px] font-bold text-white/60 hover:bg-white/6 hover:text-white">
              <ShareIcon size={13} /> Share
            </button>
            {mine && (
              <button type="button" onClick={() => void signOut().then(() => navigate('/'))}
                      className="h-8 cursor-pointer rounded-md px-2 text-[13px] font-bold text-white/60 hover:bg-white/6 hover:text-white">
                Log out
              </button>
            )}
            {share && <SharePanel who={header} mine={mine} trigger={shareBtn} close={() => setShare(false)} />}
          </div>
        )}
      </aside>

      <main className="flex min-h-[calc(100vh-40px)] min-w-0 flex-col gap-8 px-11 pb-36 pt-9 [overflow-anchor:none]">
        {header.muted && !header.blocked && (
          <div className="flex items-center gap-3 rounded-[10px] border border-white/10 bg-raised px-4 py-3 text-[14px] text-white/75">
            <span className="flex-1">Muted. Their activity won’t show in your feed or notifications.</span>
            <button type="button" onClick={() => void toggleMute()} className="cursor-pointer font-bold text-white underline underline-offset-4">Unmute</button>
          </div>
        )}
        {header.blocked ? (
          <div className="flex flex-col items-center gap-2.5 py-16 text-center">
            <span className="text-white/45"><NoEntry size={40} /></span>
            <h2 className="m-0 text-title font-extrabold">You blocked {header.username}</h2>
            <p className="m-0 text-[14px] text-white/60">To them, your profile looks like it doesn’t exist.</p>
          </div>
        ) : locked ? (
          <div className="flex flex-col items-center gap-3.5 py-16 text-center">
            <Lock size={26} />
            <h2 className="m-0 text-title font-extrabold">This profile is private</h2>
            <p className="m-0 max-w-110 text-body text-white/70">
              {header.username} asked you to be friends. Accept to see their diary, reviews and shelves.
            </p>
          </div>
        ) : (
          <>
            <Favourites
              favs={favs}
              editing={!!draft}
              mine={mine}
              onOpen={open}
              onRemove={slot => draft && setFavs(draft.favs.filter(f => f.slot !== slot))}
              onPick={() => { if (!draft) startEdit(); setPick(true); }}
            />
            <div className="flex items-end gap-6 border-b border-white/10">
              <div role="tablist" aria-label="Profile sections" className="flex flex-1 gap-7">
                {tabs.map(([id, label]) => (
                  <button key={id} type="button" role="tab" aria-selected={tab === id}
                          onClick={() => { setTab(id); if (id === 'shelves') { setShelfId(null); setShelfEdit(null); } }}
                          className={`-mb-px cursor-pointer border-b-2 pb-3 text-[15px] font-bold ${tab === id ? 'border-coral text-white' : 'border-transparent text-white/55 hover:text-white/85'}`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {tab === 'diary' && <Diary items={items} reviews={reviews} year={year} years={years} onYear={setYear} onOpen={open} mine={mine} username={header.username} onLog={t => openAdd(t)} />}
            {tab === 'reviews' && <ReviewList reviews={reviews} onOpen={open} mine={mine} onRate={() => openAdd()} />}
            {tab === 'shelves' && shelfPanel()}
          </>
        )}
      </main>

      {pick && draft && (
        <PickPanel
          kind={null}
          items={items}
          taken={draft.favs.map(f => f.mediaId)}
          onClose={() => setPick(false)}
          onPick={i => {
            setFavs([...draft.favs, { kind: i.type, slot: draft.favs.length, mediaId: i.mediaId, title: i.title, cover: i.cover }].slice(0, 4));
            setPick(false);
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
          myName={mine ? header.username : ''}
          first={profile.friends}
          total={profile.friendTotal}
          onClose={() => setDrawer(false)}
          onChanged={() => void load(true)}
          say={say}
        />
      )}
      {toast && <Toast text={toast.text} onUndo={toast.undo} onClose={() => setToast(null)} />}

    </Frame>
    </PageLoader>
    {dock(mine ? 'profile' : undefined)}
    </>
  );
}

/** The profile's layout in grey blocks: sidebar, favourites, tabs, Best of, one month. */
function ProfileSkeleton() {
  let n = 0;
  const d = () => n++ * 0.04;
  return (
    <Frame>
      <aside className="flex flex-col gap-5 border-r border-white/7 pl-12.5 pr-7 pt-9">
        <Skeleton variant="circle" w={104} delay={d()} />
        <Skeleton h={22} w={140} delay={d()} />
        <Skeleton variant="text" w="90%" delay={d()} />
        <Skeleton variant="text" w="70%" delay={d()} />
        <Skeleton h={38} w="100%" r={10} delay={d()} />
        <div className="flex flex-col">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="flex justify-between border-b border-white/7 py-3 last:border-b-0">
              <Skeleton variant="text" w={80} delay={d()} /><Skeleton variant="text" w={36} delay={d()} />
            </div>
          ))}
        </div>
      </aside>
      <main className="flex min-w-0 flex-col gap-8 px-11 pt-9">
        <Skeleton variant="text" w={90} delay={d()} />
        <div className="grid max-w-155 grid-cols-4 gap-4">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="flex flex-col gap-2"><Skeleton variant="cover" r={8} delay={d()} /><Skeleton variant="text" w="70%" delay={d()} /></div>
          ))}
        </div>
        <div className="flex gap-7 border-b border-white/10 pb-3">{[56, 64, 58].map(w => <Skeleton key={w} variant="text" w={w} delay={d()} />)}</div>
        <div className="flex items-center gap-5 rounded-panel bg-panel p-4.5">
          <Skeleton w={96} variant="cover" r={8} delay={d()} />
          <div className="flex flex-1 flex-col gap-3">
            <Skeleton variant="text" w={90} delay={d()} /><Skeleton h={24} w="50%" delay={d()} />
            <Skeleton variant="text" w="35%" delay={d()} /><Skeleton variant="text" w="60%" delay={d()} />
          </div>
        </div>
        <div className="flex gap-6 border-t border-white/7 pt-5">
          <div className="flex w-37.5 flex-col gap-2"><Skeleton h={17} w={90} delay={d()} /><Skeleton variant="text" w={60} delay={d()} /></div>
          <div className="flex gap-3.5">{[0, 1, 2, 3].map(i => <Skeleton key={i} w={92} variant="cover" delay={d()} />)}</div>
        </div>
      </main>
    </Frame>
  );
}

/** ✓ Friends ▾: the friendship, and the ways out of it, in one menu. */
function FriendsMenu({ who, muted, open, setOpen, onRemove, onMute, onReport, onBlock }: {
  who: string;
  muted: boolean;
  open: boolean;
  setOpen: (o: boolean) => void;
  onRemove: () => void;
  onMute: () => void;
  onReport: () => void;
  onBlock: () => void;
}) {
  const m = useMenu(open, () => setOpen(false));
  const ITEM = 'flex h-9.5 w-full cursor-pointer items-center rounded-control px-3 text-left text-meta font-bold hover:bg-white/8';
  return (
    <>
      <button ref={m.trigger} type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className={`${OUTLINE} w-full`}>
        <Check size={14} className="text-mint" /> Friends <ChevronDown size={11} className="opacity-70" />
      </button>
      {open && (
        <div ref={m.menu} role="menu" onKeyDown={m.onKeyDown}
             className="absolute inset-x-0 top-full z-30 mt-1.5 flex flex-col rounded-[10px] border border-white/14 bg-raised p-1.5 shadow-panel">
          <button type="button" role="menuitem" onClick={onRemove} className={ITEM}>Remove friend</button>
          <button type="button" role="menuitem" onClick={onMute} className={ITEM}>{muted ? 'Unmute' : 'Mute'} {who}</button>
          <button type="button" role="menuitem" onClick={onReport} className={ITEM}>Report</button>
          <button type="button" role="menuitem" onClick={onBlock} className={`${ITEM} text-coral-soft`}>Block {who}</button>
        </div>
      )}
    </>
  );
}

/** The page: a 300px sidebar and the main column. The dock floats over both. */
function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-full w-full grid-cols-[320px_minmax(0,1fr)] bg-ground text-white">{children}</div>
  );
}
