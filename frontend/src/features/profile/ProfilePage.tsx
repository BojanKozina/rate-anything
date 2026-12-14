/**
 * Somebody's profile: /@handle, or /profile for your own.
 *
 * Two facts decide everything on this page — whether it is mine, and whether it is
 * private and we are not friends. The second is enforced in the database: a locked
 * profile's ratings, reviews, shelves and favourites do not come back from the API
 * at all, so what is below is about what to draw, never about what to hide.
 */
import { useBadge } from '@/features/notifications/api';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import AppDock from '@/app/layout/AppDock';
import { Check, ChevronDown, ChevronLeft, Clock, Close, Lock, Pen, Share, Shelves, Star, UserPlus } from '@/components/icons';
import { CORAL, GHOST, MENU, SOLID, TOAST } from '@/components/controls';
import { useMenu } from '@/components/overlay';
import AddSheet from '@/features/library/AddSheet';
import { cachedLibrary, errText, fetchLibrary } from '@/features/library/api';
import type { LibraryItem, MediaType } from '@/features/library/api';
import { NoSuchUser, acceptFriend, askFriend, cachedProfile, dropFriend, fetchProfile, saveFavourites, saveProfile } from './api';
import type { Fav, Header, Profile, ProfilePatch, Tie } from './api';
import { feed, profileStats, shelves, swatchOf } from './data';
import { Activity, Avatar, Empty, Reviews, ShelfCards, Stats, Top4 } from './parts';
import { Editor, PickPanel, isDirty, newDraft, sameFavs, useNameCheck } from './edit';
import type { Draft } from './edit';
import { SharePanel } from './share';
import { signOut } from '@/features/auth/signOut';

type Tab = 'act' | 'rev' | 'shelf';

const TOAST_MS = 3200;
const SAVED_MS = 2600;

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
  const badge = useBadge();

  // Painted from the last visit while the refresh is in flight, so coming back to
  // a profile shows it rather than the word "Loading".
  const [profile, setProfile] = useState<Profile | null>(() => cachedProfile(own ? null : username!));
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>(profile ? 'ready' : 'loading');
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState<Tab>('act');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pick, setPick] = useState<{ kind: MediaType; slot: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [share, setShare] = useState(false);
  const [menu, setMenu] = useState<'closed' | 'open' | 'confirm'>('closed');
  const [toast, setToast] = useState('');
  const [sheet, setSheet] = useState<{ open: boolean; preset: MediaType | null }>({ open: false, preset: null });
  const [myShelf, setMyShelf] = useState<LibraryItem[]>(cachedLibrary);

  const shareBtn = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const say = (msg: string, ms = TOAST_MS) => {
    setToast(msg);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(''), ms);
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
        if (next.header.username !== username) navigate(pathOf(next.header.username), { replace: true });
      } catch (e) {
        if (asked.current !== username) return;
        if (e instanceof NoSuchUser) return setState('missing');
        setLoadError(errText(e, 'Could not load this profile.'));
        setState('error');
      }
    },
    [username, stray, navigate]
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
      setTab('act');
      setDraft(null);
      setPick(null);
      setMenu('closed');
      void load(!!held);
      return;
    }
    // quiet when something is already on screen: a refresh must not blank the page
    void load(!!profile);
  }, [load, profile, own, username]);

  // Escape leaves the editor, discarding the draft, as Cancel does.
  useEffect(() => {
    if (!draft) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // a picker or a menu on top of the editor gets the key first
      if (pick || menu !== 'closed') return;
      setDraft(null);
      setSaveError('');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [draft, pick, menu]);

  const header = profile?.header;
  const check = useNameCheck(draft?.username ?? '', header?.username ?? '');
  // The details page's back rail reads this and returns here, instead of dropping
  // the user on the home as it does for an item opened from a shelf.
  const open = (type: MediaType, mediaId: number) =>
    navigate(`/${type}s/${mediaId}`, { state: { profile: header?.username } });

  // The sheet marks what is already on your shelves, and somebody else's profile
  // never loaded them. Opened cold from a link, fetch them the first time it opens.
  const openSheet = async (preset: MediaType | null = null) => {
    setSheet({ open: true, preset });
    if (profile?.mine || myShelf.length || !profile?.me) return;
    setMyShelf(await fetchLibrary(profile.me).catch(() => []));
  };

  const events = useMemo(() => (profile ? feed(profile.items, profile.reviews) : []), [profile]);
  const stats = useMemo(
    () => (profile ? profileStats(profile.items, profile.reviews.length) : []),
    [profile]
  );
  const shelfCards = useMemo(() => (profile ? shelves(profile.items) : []), [profile]);

  if (state === 'loading') {
    return <Frame><p className="text-body text-white/55">Loading…</p></Frame>;
  }
  if (state === 'missing') {
    return (
      <Frame>
        <Empty
          icon={<Lock size={22} />}
          title={stray ? 'Nothing here' : 'No such profile'}
          body={stray ? 'There is no page at this address.' : `Nobody on RateAnything goes by @${username}.`}
          action="Back home"
          onAction={() => navigate('/home')}
        />
      </Frame>
    );
  }
  if (state === 'error' || !profile || !header) {
    return (
      <Frame>
        <p className="rounded-panel border border-coral-soft/40 bg-coral-soft/10 p-4 text-body text-coral-soft">
          {loadError || 'Could not load this profile.'}
        </p>
      </Frame>
    );
  }

  const { mine, tie, locked, items, reviews, favourites } = profile;
  const editing = !!draft;
  const dirty = editing && isDirty(draft, header, favourites);
  const favs = editing ? draft.favs : favourites;

  // ------------------------------------------------------------- friend actions

  const friendAction = async (run: (meId: string) => Promise<void>, msg: string) => {
    setBusy(true);
    try {
      await run(profile.me);
      setMenu('closed');
      if (msg) say(msg);
      await load(true);
    } catch (e) {
      say(errText(e, 'That did not work.'));
    } finally {
      setBusy(false);
    }
  };

  // --------------------------------------------------------------------- saving

  const startEdit = () => {
    setDraft(newDraft(header, favourites));
    setSaveError('');
    setMenu('closed');
    setShare(false);
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setSaveError('');
    const patch: ProfilePatch = {};
    if (draft.username !== header.username) patch.username = draft.username;
    if (draft.bio !== header.bio) patch.profile_bio = draft.bio;
    if (draft.isPublic !== header.isPublic) patch.public = draft.isPublic;
    if (draft.colour !== header.colour) patch.avatar_color = draft.colour;
    if (draft.photo !== header.photo) patch.profile_image_url = draft.photo;
    try {
      await saveProfile(header.id, patch);
      // only when they changed: the write is a delete and a re-insert of the lot
      if (!sameFavs(draft.favs, favourites)) await saveFavourites(draft.favs);
      setDraft(null);
      say('Profile updated', SAVED_MS);
      if (patch.username) {
        // renamed: still this profile, so it must not read as another person's below
        const d = draft;
        setProfile(p =>
          p
            ? {
                ...p,
                header: { ...p.header, username: d.username, bio: d.bio, isPublic: d.isPublic, colour: d.colour, photo: d.photo },
                favourites: d.favs
              }
            : p
        );
        const named = d.username;
        navigate(pathOf(named), { replace: true });
      } else await load(true);
    } catch (e) {
      // 23505 is the unique index on lower(username): somebody took it just now
      const msg = errText(e, 'Could not save your profile.');
      setSaveError(/duplicate|23505/i.test(msg) ? `@${draft.username} is already taken` : msg);
    } finally {
      setBusy(false);
    }
  };

  /** Renumbers the column it touched, so a removed favourite leaves no hole. */
  const setSlot = (kind: MediaType, slot: number, fav: Fav | null) =>
    setDraft(d => {
      if (!d) return d;
      const column = d.favs
        .filter(f => f.kind === kind && f.slot !== slot)
        .sort((a, b) => a.slot - b.slot)
        .concat(fav ? [fav] : [])
        .map((f, i) => ({ ...f, slot: i }));
      return { ...d, favs: [...d.favs.filter(f => f.kind !== kind), ...column] };
    });

  // ---------------------------------------------------------------------- parts

  const friendButtons = () => {
    if (mine) {
      return (
        <>
          <button type="button" onClick={startEdit} className={SOLID}>
            Edit profile
          </button>
          <button type="button" onClick={() => void signOut().then(() => navigate('/'))} className={GHOST}>
            Log out
          </button>
        </>
      );
    }
    if (tie === 'none') {
      return (
        <button
          type="button"
          disabled={busy}
          onClick={() => friendAction(m => askFriend(m, header.id), `Friend request sent to @${header.username}`)}
          className={`${CORAL} flex items-center gap-2 pl-3.5`}
        >
          <UserPlus size={15} />
          Add friend
        </button>
      );
    }
    if (tie === 'received') {
      return (
        <button
          type="button"
          disabled={busy}
          onClick={() => friendAction(m => acceptFriend(m, header.id), `You and @${header.username} are now friends`)}
          className={`${CORAL} flex items-center gap-2 pl-3.5`}
        >
          <Check size={15} />
          Accept request
        </button>
      );
    }
    return (
      <FriendMenu
        who={header}
        tie={tie}
        state={menu}
        busy={busy}
        onState={setMenu}
        onDrop={() => friendAction(x => dropFriend(x, header.id), tie === 'sent' ? 'Request cancelled' : `You and @${header.username} are no longer friends`)}
      />
    );
  };

  const emptyFor = (which: 'act' | 'rev') =>
    which === 'act' ? (
      mine ? (
        <Empty
          icon={<Star size={22} />}
          title="Nothing here yet"
          body="Rate, start or finish something and it shows up here for you and your friends."
          action="Rate something"
          onAction={() => void openSheet()}
        />
      ) : (
        <Empty icon={<Star size={22} />} title="No activity yet" body={`@${header.username} hasn’t rated or finished anything yet.`} />
      )
    ) : mine ? (
      <Empty
        icon={<Pen size={22} />}
        title="No reviews yet"
        body="Write a review from any game, movie or book page. Your best one can live here."
        action="Find something to review"
        onAction={() => void openSheet()}
      />
    ) : (
      <Empty icon={<Pen size={22} />} title="No reviews yet" body={`@${header.username} hasn’t written any reviews.`} />
    );

  const tabs: [Tab, string, string][] = [
    ['act', 'Activity', ''],
    ['rev', 'Reviews', ''],
    ['shelf', 'Shelves', '']
  ];

  return (
    <Frame glow={swatchOf(header.username, header.colour)[2]} cover={favourites[0]?.cover}>
      {editing ? (
        <Editor
          who={header}
          draft={draft}
          set={patch => setDraft(d => (d ? { ...d, ...patch } : d))}
          dirty={dirty}
          check={check}
          busy={busy}
          error={saveError}
          onCancel={() => {
            setDraft(null);
            setSaveError('');
          }}
          onSave={save}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-7">
          <Avatar name={header.username} photo={header.photo} colour={header.colour} size={120} />
          <div className="flex min-w-65 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-display font-extrabold">{header.username}</h1>
              {!header.isPublic && (
                <span
                  title={mine ? 'Only your friends can see your ratings, reviews and shelves' : `Only friends can see @${header.username}’s profile`}
                  className="flex h-6.5 items-center gap-1.5 rounded-full border border-white/16 bg-white/8 px-2.5 text-micro font-extrabold text-white/85"
                >
                  <Lock size={12} />
                  Private
                </span>
              )}
              {tie === 'friends' && (
                <span className="flex h-6.5 items-center rounded-full border border-mint/30 bg-mint/12 px-2.5 text-micro font-extrabold text-mint">
                  Friends
                </span>
              )}
            </div>
            {header.bio && <p className="max-w-140 text-body text-white/82">{header.bio}</p>}
          </div>
          <div className="relative flex gap-2.5">
            {friendButtons()}
            <button
              ref={shareBtn}
              type="button"
              aria-label="Share profile"
              aria-haspopup="dialog"
              aria-expanded={share}
              onClick={() => {
                setShare(s => !s);
                setMenu('closed');
              }}
              className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/20 transition-colors hover:bg-white/8 ${
                share ? 'bg-white/10' : ''
              }`}
            >
              <Share size={15} />
            </button>
            {share && <SharePanel who={header} mine={mine} trigger={shareBtn} close={() => setShare(false)} />}
          </div>
        </div>
      )}

      {locked ? (
        <div className="flex flex-col items-center gap-3.5 rounded-[20px] border-[1.5px] border-dashed border-white/14 bg-[rgba(18,14,16,.6)] px-8 py-16 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-white/12 bg-white/6 text-white/85">
            <Lock size={26} />
          </span>
          <h2 className="text-title font-extrabold">This profile is private</h2>
          <p className="max-w-110 text-body text-white/70">
            {tie === 'sent'
              ? `@${header.username} has your friend request. Once they accept it you will see their ratings, reviews, favourites and shelves.`
              : `Add @${header.username} as a friend to see their ratings, reviews, favourites and shelves. @${header.username} will need to accept your request.`}
          </p>
          {tie !== 'sent' && <span className="mt-1.5">{friendButtons()}</span>}
        </div>
      ) : (
        <>
          {/* pulled up under the header: it reads as part of it, not as a section */}
          <div className="-mt-7">
            <Stats cells={stats} dim={editing} />
          </div>

          <Top4
            favs={favs}
            username={header.username}
            onOpen={open}
            onPick={mine ? (kind, slot) => (editing ? setPick({ kind, slot }) : startEdit()) : undefined}
            onDrop={editing ? (kind, slot) => setSlot(kind, slot, null) : undefined}
          />

          {!editing && (
            <section className="flex flex-col gap-4.5">
              <div role="tablist" aria-label="Profile sections" className="flex gap-7 border-b border-white/10">
                {tabs.map(([id, label, n]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    onClick={() => setTab(id)}
                    className={`-mb-px cursor-pointer border-b-2 pb-3 text-body font-bold transition-colors ${
                      tab === id ? 'border-coral text-white' : 'border-transparent text-white/55 hover:text-white/85'
                    }`}
                  >
                    {label} {n && <span className="font-normal text-white/40">{n}</span>}
                  </button>
                ))}
              </div>

              {tab === 'act' &&
                (events.length ? (
                  <Activity events={events} mine={mine} username={header.username} onOpen={open} />
                ) : (
                  emptyFor('act')
                ))}
              {tab === 'rev' && (reviews.length ? <Reviews reviews={reviews} onOpen={open} /> : emptyFor('rev'))}
              {tab === 'shelf' &&
                (items.length ? (
                  <ShelfCards shelves={shelfCards} mine={mine} onOpen={open} />
                ) : (
                  <Empty
                    icon={<Shelves size={22} />}
                    title={mine ? 'Nothing on your shelves yet' : 'Nothing on these shelves yet'}
                    body={
                      mine
                        ? 'Add a game, a film or a book and your shelves fill in from there.'
                        : `@${header.username} hasn’t shelved anything yet.`
                    }
                    action={mine ? 'Add something' : undefined}
                    onAction={() => void openSheet()}
                  />
                ))}
            </section>
          )}
        </>
      )}

      {pick && draft && (
        <PickPanel
          kind={pick.kind}
          items={items}
          taken={draft.favs.filter(f => f.kind === pick.kind).map(f => f.mediaId)}
          onClose={() => setPick(null)}
          onPick={item => {
            setSlot(pick.kind, pick.slot, {
              kind: pick.kind, slot: pick.slot, mediaId: item.mediaId, title: item.title, cover: item.cover
            });
            setPick(null);
          }}
        />
      )}

      {toast && (
        <div
          role="status"
          className={TOAST}
        >
          <span className="flex h-5.5 w-5.5 items-center justify-center rounded-full bg-mint/16 text-mint">
            <Check size={12} />
          </span>
          {toast}
          <button type="button" onClick={() => setToast('')} aria-label="Dismiss" className="cursor-pointer text-white/50 hover:text-white">
            <Close size={13} />
          </button>
        </div>
      )}

      <AddSheet
        open={sheet.open}
        preset={sheet.preset}
        library={mine ? items : myShelf}
        onClose={() => setSheet({ open: false, preset: null })}
      />

      {/* Fixed, not absolute: this page scrolls in the app shell, and an absolute
          dock would scroll away with it. */}
      <div className="pointer-events-none fixed inset-0 z-40 [&>*]:pointer-events-auto">
        <AppDock
          onHome={() => navigate('/home')}
          onProfile={() => navigate('/profile')}
          notifications={badge}
          here={mine ? 'profile' : undefined}
        />
      </div>
    </Frame>
  );
}

/** Requested and Friends are the same control: a state, and one way out of it. */
function FriendMenu({
  who, tie, state, busy, onState, onDrop
}: {
  who: Header;
  tie: Tie;
  state: 'closed' | 'open' | 'confirm';
  busy: boolean;
  onState: (s: 'closed' | 'open' | 'confirm') => void;
  onDrop: () => void;
}) {
  const close = () => onState('closed');
  const m = useMenu(state !== 'closed', close);
  const sent = tie === 'sent';
  const ITEM = 'flex h-8.5 cursor-pointer items-center rounded-control px-2.5 text-meta font-bold';

  return (
    <span className="relative">
      <button
        ref={m.trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={state !== 'closed'}
        onClick={() => onState(state === 'closed' ? 'open' : 'closed')}
        className={`${GHOST} flex items-center gap-2`}
      >
        {sent ? <Clock size={14} /> : <Check size={14} className="text-mint" />}
        {sent ? 'Requested' : 'Friends'}
        <ChevronDown size={11} className="opacity-70" />
      </button>
      {state !== 'closed' && (
        <div
          ref={m.menu}
          role="menu"
          onKeyDown={m.onKeyDown}
          className={`${MENU} left-0 top-11 w-50 motion-safe:animate-[pop_.16s_ease-out_both]`}
        >
          {state === 'open' ? (
            // Cancelling your own request needs no confirmation; ending a friendship
            // does, and a browser confirm() would be the wrong place to ask it.
            <button
              type="button"
              role="menuitem"
              onClick={() => (sent ? onDrop() : onState('confirm'))}
              className={`${ITEM} text-coral-soft hover:bg-coral/12`}
            >
              {sent ? 'Cancel request' : 'Remove friend'}
            </button>
          ) : (
            <>
              <span className="block px-2.5 py-1.5 text-meta text-white/70">
                Remove @{who.username}?{!who.isPublic && ' Their profile locks again.'}
              </span>
              <button type="button" role="menuitem" disabled={busy} onClick={onDrop} className={`${ITEM} text-coral-soft hover:bg-coral/12`}>
                Yes, remove
              </button>
              <button type="button" role="menuitem" onClick={close} className={`${ITEM} hover:bg-white/8`}>
                Keep them
              </button>
            </>
          )}
        </div>
      )}
    </span>
  );
}

/**
 * The page itself: the column, room for the dock, and a way back.
 *
 * `glow` is the person's avatar colour and `cover` their first favourite: together
 * they wash the top of the page, so a profile looks like someone rather than a form.
 */
function Frame({ children, glow, cover }: { children: React.ReactNode; glow?: string; cover?: string | null }) {
  const navigate = useNavigate();
  return (
    <div className="relative min-h-full w-full overflow-hidden bg-ground text-white">
      {glow && (
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-130 [mask-image:linear-gradient(180deg,#000_45%,transparent)]">
          {cover && <img src={cover} alt="" className="h-full w-full scale-110 object-cover opacity-25 blur-[48px] saturate-[1.1]" />}
          <div
            className="absolute inset-0"
            style={{
              background: `radial-gradient(70% 90% at 20% 0%, color-mix(in oklab, ${glow} 26%, transparent), transparent 70%), linear-gradient(180deg, transparent 40%, var(--color-ground))`
            }}
          />
        </div>
      )}
      <div className="relative mx-auto flex max-w-280 flex-col gap-12 px-10 pb-38 pt-8">
        <button
          type="button"
          // back to wherever you came from; opened cold (no history) it goes home
          onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/home'))}
          className="-mb-8 -ml-2 flex w-fit cursor-pointer items-center gap-1 rounded-control px-2 py-1 text-meta font-semibold text-white/65 transition-colors hover:bg-white/6 hover:text-white"
        >
          <ChevronLeft size={16} />
          Back
        </button>
        {children}
      </div>
    </div>
  );
}
