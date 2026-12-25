/**
 * Friends: the stats row on the profile sidebar, and the drawer it opens. The drawer
 * is also where people are found: friends are filtered here as you type, everyone
 * else is searched on the server (find_people), which leaves out friends, you and
 * anyone blocked either way.
 */
import { LINK, SMALL } from '@/components/controls';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Close } from '@/components/icons';
import { useDialog, useMenu } from '@/components/overlay';
import { Skeleton } from '@/components/Skeleton';
import { errText } from '@/features/library/api';
import { acceptFriend, askFriend, dismissSuggestion, dropFriend, fetchAllFriends, fetchSuggestions, findPeople, SEARCH_MAX, SEARCH_MIN } from './api';
import type { Person } from './api';
import { initialOf, swatchOf } from './data';
import { mute, undoBlock, unmute } from './safety';
import { BlockDialog } from './safetyUi';
import { STAT } from './sidebar';
import { DROP, EDGE } from '@/features/media/parts';
import { MENU_ROW } from '@/features/library/StatusOptions';
import { openLeave, useFriends, useLeft } from '@/features/left/data';
import { clearFeedCache, fetchFeed } from '@/features/notifications/api';
import type { Note } from '@/features/notifications/data';
import { fetchFriendFeed, fetchTwins } from '@/features/home/widgets/data';
import type { FriendEvent } from '@/features/home/widgets/data';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------------- the stats row

export function FriendsRow({ faces, total, news, open, onOpen, trigger }: {
  faces: Person[];
  total: number;
  /** Someone is waiting for an answer. */
  news: boolean;
  open: boolean;
  onOpen: () => void;
  trigger: React.Ref<HTMLButtonElement>;
}) {
  return (
    <button ref={trigger} type="button" onClick={onOpen} aria-haspopup="dialog" aria-expanded={open} className={`${STAT} cursor-pointer hover:text-ink`}>
      Friends
      <span aria-hidden className="ml-auto flex">
        {faces.slice(0, 3).map(p => <span key={p.id} className="-ml-2 rounded-full ring-2 ring-ground"><Face p={p} size={23} /></span>)}
      </span>
      <b className="ml-1!">{total.toLocaleString('en-US')}</b>
      {news && <i role="img" aria-label="New requests" className="h-2 w-2 rounded-full bg-coral" />}
    </button>
  );
}

function Face({ p, size }: { p: Pick<Person, 'username' | 'colour' | 'photo'>; size: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full font-bold text-[#151213]"
      style={{
        width: size, height: size, fontSize: Math.round(size * 0.4),
        background: p.photo ? `url(${p.photo}) center/cover no-repeat, var(--color-raised)` : swatchOf(p.username, p.colour)[2]
      }}
    >
      {p.photo ? '' : initialOf(p.username)}
    </span>
  );
}

const NONE: Note[] = [];

/** Friend requests waiting on you, off the same feed the bell reads. */
export function useRequests(on: boolean) {
  const [waiting, setWaiting] = useState<Note[]>([]);
  useEffect(() => {
    if (!on) return;
    let live = true;
    const read = () => void fetchFeed().then(f => live && setWaiting(f.notes.filter(n => n.kind === 'request' && n.who))).catch(() => {});
    read();
    window.addEventListener('ra-friends-changed', read);
    return () => {
      live = false;
      window.removeEventListener('ra-friends-changed', read);
    };
  }, [on]);
  // the same page goes from your profile to a friend's without unmounting
  return on ? waiting : NONE;
}

/** "gave Hades 4 stars", "finished Annihilation" */
const did = (e: FriendEvent) => (e.verb === 'rated' ? `gave ${e.title} ${e.rating} star${e.rating === 1 ? '' : 's'}` : `${e.verb} ${e.title}`);

// ------------------------------------------------------------------- the drawer

export function FriendsDrawer({ owner, mine, me, first, total, requests, onClose, onChanged, say }: {
  owner: { id: string; username: string };
  mine: boolean;
  me: string;
  /** The first page, already loaded with the profile. */
  first: Person[];
  total: number;
  requests: Note[];
  onClose: () => void;
  /** The friend list changed: the profile should refresh its row. */
  onChanged: () => void;
  say: (text: string, undo?: () => void) => void;
}) {
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState<string | null>(null);
  const [blocking, setBlocking] = useState<Person | null>(null);
  const close = () => {
    if (menuOpen) return setMenuOpen(null); // Esc closes an open ⋯ first
    if (blocking) return;
    if (reduced()) return onClose();
    setLeaving(true);
    setTimeout(onClose, 240);
  };
  const panel = useDialog(true, close);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const [friends, setFriends] = useState(first);
  const [all, setAll] = useState(first.length >= total);
  const [showAll, setShowAll] = useState(false);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [folding, setFolding] = useState<string | null>(null);
  const [ties, setTies] = useState<Record<string, Person['tie']>>({});
  const [q, setQ] = useState('');
  const [people, setPeople] = useState<Person[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState('');
  const [suggest, setSuggest] = useState<Person[]>([]);

  const { waiting: gifts } = useLeft();
  /** Friends whose shelf is there to see and still empty. */
  const quiet = new Set(useFriends(mine)?.filter(f => f.logged === false).map(f => f.id));

  const needle = q.trim().toLowerCase();
  const fetchingAll = useRef(false);
  const loadAll = () => {
    if (all || fetchingAll.current) return;
    fetchingAll.current = true;
    fetchAllFriends(owner.id).then(list => { setFriends(list); setAll(true); }).catch(() => {}).finally(() => { fetchingAll.current = false; });
  };

  /** How alike you rate, and the last thing they did. Extras: a list without them still works. */
  const [more, setMore] = useState<Record<string, { match?: number; did?: string }>>({});
  useEffect(() => {
    if (!mine) return;
    fetchSuggestions().then(setSuggest).catch(() => setSuggest([]));
    const add = (rows: [string, { match?: number; did?: string }][]) =>
      setMore(m => rows.reduce((all, [id, v]) => ({ ...all, [id]: { ...all[id], ...v } }), m));
    fetchTwins('all').then(t => add(t.map(x => [x.id, { match: x.match }]))).catch(() => {});
    // newest first, so reversed leaves the newest standing
    fetchFriendFeed(me).then(f => add(f.filter(e => !e.muted).reverse().map(e => [e.userId, { did: did(e) }]))).catch(() => {});
  }, [mine, me]);

  // the server half of search, debounced; a newer query wins
  useEffect(() => {
    setPeople(null);
    setSearchErr('');
    if (needle.length < SEARCH_MIN) return setSearching(false);
    loadAll();
    setSearching(true);
    let live = true;
    const t = setTimeout(() => {
      findPeople(needle)
        .then(r => live && setPeople(r))
        .catch(e => live && setSearchErr(errText(e, 'Could not search right now.')))
        .finally(() => live && setSearching(false));
    }, 450);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needle]);

  const tieOf = (p: Person) => ties[p.id] ?? p.tie;
  const listed = friends.filter(p => !gone.has(p.id));
  const matching = needle ? listed.filter(p => p.username.includes(needle)) : listed;
  const shown = needle || showAll ? matching : matching.slice(0, 8);
  // on someone else's profile, people already in their list aren't repeated below
  const strangers = useMemo(() => (people ?? []).filter(p => !friends.some(f => f.id === p.id)), [people, friends]);

  // ----- actions

  const toggleRequest = async (p: Person) => {
    const was = tieOf(p);
    const next = was === 'sent' ? 'none' : 'sent';
    setTies(t => ({ ...t, [p.id]: next }));
    try {
      await (next === 'sent' ? askFriend(me, p.id) : dropFriend(me, p.id));
    } catch (e) {
      setTies(t => ({ ...t, [p.id]: was }));
      say(errText(e, 'That did not work.'));
    }
  };

  const hideRow = (id: string, on: boolean) =>
    setGone(g => {
      const n = new Set(g);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  /** Folds the row away, then waits out the Undo before writing anything. */
  const remove = (p: Person) => {
    setMenuOpen(null);
    const after = () => {
      setFolding(null);
      hideRow(p.id, true);
      let undone = false;
      const t = setTimeout(() => {
        if (!undone) void dropFriend(me, p.id).then(onChanged).catch(e => { hideRow(p.id, false); say(errText(e, 'That did not work.')); });
      }, 4000);
      say(`${p.username} removed`, () => {
        undone = true;
        clearTimeout(t);
        hideRow(p.id, false);
      });
    };
    if (reduced()) return after();
    setFolding(p.id);
    setTimeout(after, 300);
  };

  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const waiting = requests.filter(r => !answered.has(r.key));
  const answer = (r: Note, on: boolean) => setAnswered(a => new Set(on ? [...a, r.key] : [...a].filter(k => k !== r.key)));
  const accept = async (r: Note) => {
    answer(r, true);
    try {
      await acceptFriend(me, r.who!.id);
      clearFeedCache();
      say(`You and ${r.who!.username} are friends`);
      onChanged();
      setFriends(f => [...f, { ...r.who!, photo: r.who!.avatar, mutual: 0, tie: 'friends' }]);
    } catch (e) {
      answer(r, false);
      say(errText(e, 'Could not accept that.'));
    }
  };
  /** Nothing is written until the Undo has gone. */
  const ignore = (r: Note) => {
    answer(r, true);
    const t = setTimeout(() => void dropFriend(me, r.who!.id).then(clearFeedCache).catch(() => answer(r, false)), 4000);
    say(`Request from ${r.who!.username} ignored`, () => { clearTimeout(t); answer(r, false); });
  };

  const muteThem = async (p: Person) => {
    setMenuOpen(null);
    try {
      await mute(p.id);
      say(`${p.username} muted`, () => void unmute(p.id).catch(() => {}));
    } catch (e) {
      say(errText(e, 'That did not work.'));
    }
  };

  // ----- pieces

  const action = (p: Person) => {
    const tie = tieOf(p);
    if (tie === 'me') return <span className={TAG}>You</span>;
    if (mine && tie === 'friends') {
      return (
        <RowMenu
          p={p}
          open={menuOpen === p.id}
          setOpen={o => setMenuOpen(o ? p.id : null)}
          onView={() => { onClose(); navigate(`/@${p.username}`, { state: { from: 'profile' } }); }}
          onLeave={() => { onClose(); openLeave({ friend: p }); }}
          onRemove={() => remove(p)}
          onMute={() => void muteThem(p)}
          onBlock={() => { setMenuOpen(null); setBlocking(p); }}
        />
      );
    }
    if (tie === 'friends') return <span className={TAG}>Friends</span>;
    if (tie === 'received') return <span className={TAG}>Asked you</span>;
    const sent = tie === 'sent';
    return (
      <button
        type="button"
        onClick={() => void toggleRequest(p)}
        aria-pressed={sent}
        aria-label={sent ? `Cancel request to ${p.username}` : `Add ${p.username} as a friend`}
        className={SMALL}
      >
        {sent ? 'Request sent' : 'Add friend'}
      </button>
    );
  };

  const sub = (p: Person) =>
    tieOf(p) === 'me' ? 'That’s you'
    : !mine && tieOf(p) === 'friends' ? 'Your friend too'
    : quiet.has(p.id) ? 'Nothing logged yet'
    : more[p.id]?.did ?? (p.mutual ? `${p.mutual} friend${p.mutual === 1 ? '' : 's'} in common` : '');

  const goTo = (username: string) => { onClose(); navigate(`/@${username}`, { state: { from: 'profile' } }); };
  /** One person: face and name open their profile, `end` is what you can do about them. */
  const line = (p: Pick<Person, 'id' | 'username' | 'colour' | 'photo'>, i: number, under: string, end: React.ReactNode, cls = '') => (
    <li key={p.id} className={`fd-row relative flex items-center gap-2 rounded-card p-2.5 hover:bg-ink/5 ${cls}`} style={{ animationDelay: cls.includes('gone') ? '0s' : `${Math.min(i, 10) * 0.03}s` }}>
      <button type="button" onClick={() => goTo(p.username)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 text-left leading-[1.35]">
        <Face p={p} size={48} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5"><b className="truncate text-[16px]">{p.username}</b>{more[p.id]?.match !== undefined && <span className={TAG}>{more[p.id].match}% match</span>}</span>
          {under && <span className="mt-0.5 block truncate text-[14px] text-ink/58">{under}</span>}
        </span>
      </button>
      {end}
    </li>
  );
  const row = (p: Person, i: number) => line(p, i, sub(p), action(p), folding === p.id ? 'gone' : menuOpen === p.id ? 'z-20' : '');
  const list = (rows: React.ReactNode) => <ul className="flex flex-col">{rows}</ul>;

  const title = mine ? 'Friends' : `${owner.username}’s friends`;
  const hint = mine ? 'Search friends or find people' : `Search ${owner.username}’s friends or find people`;
  const count = total - (friends.length - listed.length);

  return (
    <div className="fixed inset-x-0 bottom-0 top-7 z-60">
      <div aria-hidden className={`fd-back ${leaving ? 'out' : ''} absolute inset-0 bg-[rgba(9,7,8,.7)]`} onClick={close} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`fd-panel ${leaving ? 'out' : ''} absolute inset-y-0 right-0 flex w-[min(440px,calc(100vw-60px))] flex-col border-l border-ink/12 bg-[#161213] text-ink`}
      >
        <header className="flex items-center justify-between gap-3 pb-4 pl-6 pr-4.5 pt-4.5">
          <h2 className="truncate text-[26px] font-bold tracking-[-0.02em]">{title} <span className="text-ink/62 tabular-nums">{count.toLocaleString('en-US')}</span></h2>
          <button type="button" onClick={close} aria-label="Close friends" className={EDGE}>Close</button>
        </header>

        <label className="mx-5.5 flex h-12 shrink-0 items-center gap-3 rounded-card border border-ink/20 bg-[#1d1819] px-4 focus-within:border-coral">
          <svg aria-hidden width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className="shrink-0"><circle cx="8.5" cy="8.5" r="6" /><path d="M13 13l5 5" /></svg>
          <input ref={input} value={q} maxLength={SEARCH_MAX} onChange={e => setQ(e.target.value)}
                 aria-label={hint} placeholder={hint}
                 className="min-w-0 flex-1 bg-transparent text-[16px] font-semibold outline-none! placeholder:text-ink/50" />
        </label>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 [scrollbar-width:none]!">
          {needle ? (
            <>
              {matching.length > 0 && <><Head>{mine ? 'All friends' : title}</Head>{list(matching.map(row))}</>}
              {needle.length < SEARCH_MIN ? (
                <Note1 title="Keep typing">Type at least {SEARCH_MIN} letters to search everyone.</Note1>
              ) : searching ? (
                <><Head>People</Head>{[0, 1].map(i => (
                  <div key={i} className="flex items-center gap-3.5 p-2.5">
                    <Skeleton variant="circle" w={48} delay={i * 0.08} />
                    <div className="flex flex-1 flex-col gap-2"><Skeleton variant="text" w="40%" delay={i * 0.08} /><Skeleton variant="text" w="25%" delay={i * 0.08 + 0.04} /></div>
                  </div>
                ))}</>
              ) : searchErr ? (
                <p role="alert" className="p-2.5 text-[15px] text-coral-soft">{searchErr}</p>
              ) : strangers.length ? (
                <><Head>People</Head>{list(strangers.map(row))}</>
              ) : !matching.length && <Note1 title="Nobody by that name">Check the spelling.</Note1>}
            </>
          ) : (
            <>
              {waiting.length > 0 && (
                <><Head>Wants to be friends</Head>{list(waiting.map((r, i) => line({ ...r.who!, photo: r.who!.avatar }, i, r.meta ?? '', (
                  <span className="flex shrink-0 gap-1.5">
                    <button type="button" aria-label={`Accept ${r.who!.username}`} onClick={() => void accept(r)} className={`${SMALL} border-coral bg-coral text-ink-inverse hover:border-coral-hover hover:bg-coral-hover`}>Accept</button>
                    <button type="button" aria-label={`Ignore ${r.who!.username}`} onClick={() => ignore(r)} className={SMALL}>Ignore</button>
                  </span>
                ))))}</>
              )}
              {mine && listed.length > 0 && (
                <button type="button" onClick={() => { onClose(); navigate('/left'); }} className="flex w-full cursor-pointer items-center border-b border-ink/10 py-3 pl-2 pr-1.5 text-left leading-[1.35] hover:bg-ink/5">
                  <span className="min-w-0 flex-1">
                    <b className="block text-[16px]">Left for you</b>
                    <span className="mt-0.5 block truncate text-[14px] text-ink/58">{gifts[0] ? `${gifts[0].media.title}, from ${gifts[0].friend.username}` : 'Nothing waiting'}</span>
                  </span>
                  {gifts.length > 0 && <b className="flex h-6 min-w-6 items-center justify-center rounded-md bg-ink px-1.5 text-[14px] text-ink-inverse tabular-nums">{gifts.length}</b>}
                </button>
              )}
              {listed.length > 0 ? (
                <><Head>{mine ? 'All friends' : title}</Head>{list(shown.map(row))}</>
              ) : (
                <Note1 title={mine ? 'No friends yet' : 'No friends to show'}>{mine && 'Search for someone above.'}</Note1>
              )}
              {!showAll && count > 8 && (
                <button type="button" onClick={() => { setShowAll(true); loadAll(); }} className={`${LINK} m-2.5`}>Show all {count.toLocaleString('en-US')}</button>
              )}
              {mine && suggest.length > 0 && (
                <><Head>People you may know</Head>{list(suggest.map((p, i) => line(p, i, sub(p), (
                  <>
                    {action(p)}
                    <button type="button" aria-label={`Hide ${p.username} from suggestions`}
                            onClick={() => { setSuggest(s => s.filter(x => x.id !== p.id)); void dismissSuggestion(p.id).catch(() => {}); }}
                            className={DOTS}><Close size={11} /></button>
                  </>
                ))))}</>
              )}
            </>
          )}
        </div>

      </div>

      {blocking && (
        <BlockDialog
          who={{ id: blocking.id, username: blocking.username, colour: blocking.colour, photo: blocking.photo }}
          friends
          onClose={() => setBlocking(null)}
          onDone={() => {
            const p = blocking;
            setBlocking(null);
            hideRow(p.id, true);
            onChanged();
            say(`${p.username} blocked`, () => void undoBlock(p.id).then(() => { hideRow(p.id, false); onChanged(); }).catch(() => {}));
          }}
        />
      )}
    </div>
  );
}

const TAG = 'shrink-0 text-[14px] font-semibold text-ink/55';
const DOTS = 'flex h-7.5 w-7.5 shrink-0 cursor-pointer items-center justify-center rounded-control text-ink/60 hover:bg-ink/12 hover:text-ink';
const Head = ({ children }: { children: React.ReactNode }) => <h3 className="mx-2.5 mb-1.5 mt-3.5 text-[14px] font-bold text-ink/60">{children}</h3>;
const Note1 = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="mx-auto flex max-w-82.5 flex-col items-center gap-2 px-5 py-15 text-center text-[15px] leading-normal text-ink/70">
    <b className="text-[20px] text-ink">{title}</b>{children}
  </div>
);

function RowMenu({ p, open, setOpen, onView, onLeave, onRemove, onMute, onBlock }: {
  p: Person;
  open: boolean;
  setOpen: (o: boolean) => void;
  onView: () => void;
  onLeave: () => void;
  onRemove: () => void;
  onMute: () => void;
  onBlock: () => void;
}) {
  const m = useMenu(open, () => setOpen(false));
  const items: [string, () => void, string?][] = [
    ['Leave something', onLeave], ['View profile', onView], ['Remove friend', onRemove], [`Mute ${p.username}`, onMute], [`Block ${p.username}`, onBlock, 'text-coral-soft']
  ];
  return (
    <span className="relative">
      <button ref={m.trigger} type="button" aria-label={`More for ${p.username}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className={`${DOTS} text-[13px] tracking-[1px]`}>
        •••
      </button>
      {open && (
        <div ref={m.menu} role="menu" onKeyDown={m.onKeyDown} className={`${DROP} right-0 top-9!`}>
          {items.map(([label, run, cls]) => <button key={label} type="button" role="menuitem" onClick={run} className={`${MENU_ROW} ${cls ?? ''}`}>{label}</button>)}
        </div>
      )}
    </span>
  );
}
