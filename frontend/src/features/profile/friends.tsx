/**
 * Friends: the stats row on the profile sidebar, and the drawer it opens. The drawer
 * is also where people are found: friends are filtered here as you type, everyone
 * else is searched on the server (find_people), which leaves out friends, you and
 * anyone blocked either way.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Check, Close, Plus } from '@/components/icons';
import { useDialog, useMenu } from '@/components/overlay';
import { Skeleton } from '@/components/Skeleton';
import { errText } from '@/features/library/api';
import { askFriend, dismissSuggestion, dropFriend, fetchAllFriends, fetchSuggestions, findPeople, SEARCH_MAX, SEARCH_MIN } from './api';
import type { Person } from './api';
import { initialOf, swatchOf } from './data';
import { mute, undoBlock, unmute } from './safety';
import { BlockDialog, MUTE_ICON, NO_ENTRY_ICON } from './safetyUi';
import { profileUrl } from './share';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------------- the stats row

export function FriendsRow({ faces, total, open, onOpen, trigger }: {
  faces: Person[];
  total: number;
  open: boolean;
  onOpen: () => void;
  trigger: React.Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={trigger}
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-expanded={open}
      className="group flex w-full cursor-pointer items-center justify-between border-t border-white/7 py-2.75 text-left focus-visible:outline-2 focus-visible:outline-white"
    >
      <span className="text-[14px] text-white/60 transition-colors group-hover:text-white">Friends</span>
      <span className="flex items-center">
        <span aria-hidden className="mr-1 flex">
          {faces.slice(0, 4).map((p, i) => (
            <span key={p.id} className={`fd-face rounded-full ring-2 ring-[#0B0909] ${i ? '-ml-2 group-hover:-ml-0.5' : ''}`}>
              <Face p={p} size={22} round />
            </span>
          ))}
        </span>
        <span className="w-16 text-center text-[16px] font-extrabold tabular-nums">{total.toLocaleString('en-US')}</span>
        <span aria-hidden className="w-3 text-[13px] text-white/50 transition-transform group-hover:translate-x-0.75 motion-reduce:transition-none">›</span>
      </span>
    </button>
  );
}

function Face({ p, size, round }: { p: Pick<Person, 'username' | 'colour' | 'photo'>; size: number; round?: boolean }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center font-extrabold text-ink-inverse"
      style={{
        width: size, height: size, fontSize: Math.round(size * 0.42), borderRadius: round ? '50%' : 11,
        background: p.photo ? `url(${p.photo}) center/cover no-repeat, var(--color-raised)` : swatchOf(p.username, p.colour)[2]
      }}
    >
      {p.photo ? '' : initialOf(p.username)}
    </span>
  );
}

// ------------------------------------------------------------------- the drawer

export function FriendsDrawer({ owner, mine, me, myName, first, total, onClose, onChanged, say }: {
  owner: { id: string; username: string };
  mine: boolean;
  me: string;
  myName: string;
  /** The first page, already loaded with the profile. */
  first: Person[];
  total: number;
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
  const [copied, setCopied] = useState(false);

  const needle = q.trim().toLowerCase();
  const fetchingAll = useRef(false);
  const loadAll = () => {
    if (all || fetchingAll.current) return;
    fetchingAll.current = true;
    fetchAllFriends(owner.id).then(list => { setFriends(list); setAll(true); }).catch(() => {}).finally(() => { fetchingAll.current = false; });
  };

  useEffect(() => {
    if (mine) fetchSuggestions().then(setSuggest).catch(() => setSuggest([]));
  }, [mine]);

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

  const muteThem = async (p: Person) => {
    setMenuOpen(null);
    try {
      await mute(p.id);
      say(`${p.username} muted`, () => void unmute(p.id).catch(() => {}));
    } catch (e) {
      say(errText(e, 'That did not work.'));
    }
  };

  const copy = async () => {
    await navigator.clipboard?.writeText(profileUrl(myName)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  // ----- pieces

  const action = (p: Person) => {
    const tie = tieOf(p);
    if (tie === 'me') return <span className="text-[13px] font-bold text-white/45">You</span>;
    if (mine && tie === 'friends') {
      return (
        <RowMenu
          p={p}
          open={menuOpen === p.id}
          setOpen={o => setMenuOpen(o ? p.id : null)}
          onView={() => { onClose(); navigate(`/@${p.username}`, { state: { from: 'profile' } }); }}
          onRemove={() => remove(p)}
          onMute={() => void muteThem(p)}
          onBlock={() => { setMenuOpen(null); setBlocking(p); }}
        />
      );
    }
    if (tie === 'friends') return <span className="text-[13px] font-bold text-white/55">Friends</span>;
    if (tie === 'received') return <span className="text-[13px] font-bold text-white/55">Asked you</span>;
    const sent = tie === 'sent';
    return (
      <button
        type="button"
        onClick={() => void toggleRequest(p)}
        aria-pressed={sent}
        aria-label={sent ? `Cancel request to ${p.username}` : `Add ${p.username} as a friend`}
        className={`flex h-8.5 min-w-26 cursor-pointer items-center justify-center gap-1.5 rounded-[9px] border px-3 text-[14px] font-bold transition-transform active:scale-94 motion-reduce:transition-none ${
          sent ? 'border-white/20 text-white/80 hover:border-white/35' : 'border-[rgba(255,113,113,.45)] bg-[rgba(255,113,113,.08)] text-[#FF9A9A] hover:bg-[rgba(255,113,113,.14)]'
        }`}
      >
        {sent ? <><span className="fd-pop flex"><Check size={12} /></span> Request sent</> : <><Plus size={12} /> Add friend</>}
      </button>
    );
  };

  const sub = (p: Person) =>
    tieOf(p) === 'me' ? 'That’s you'
    : !mine && tieOf(p) === 'friends' ? 'Your friend too'
    : p.mutual ? `${p.mutual} mutual friend${p.mutual === 1 ? '' : 's'}` : '';

  const row = (p: Person, i: number, extra?: React.ReactNode) => (
    <li
      key={p.id}
      className={`fd-row group relative flex items-center gap-3.5 rounded-[12px] px-2.5 py-2.5 hover:bg-white/4.5 ${folding === p.id ? 'gone' : ''} ${menuOpen === p.id ? 'z-20' : ''}`}
      style={{ animationDelay: folding === p.id ? '0s' : `${Math.min(i, 10) * 0.035}s` }}
    >
      <button type="button" onClick={() => { onClose(); navigate(`/@${p.username}`, { state: { from: 'profile' } }); }} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left">
        <span className="transition-transform duration-200 group-hover:-rotate-3 group-hover:scale-106 motion-reduce:transition-none">
          <Face p={p} size={46} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[16px] font-bold">{p.username}</span>
          {sub(p) && <span className="mt-0.5 text-[14px] text-white/55">{sub(p)}</span>}
        </span>
      </button>
      {extra}
      {action(p)}
    </li>
  );

  const Head = ({ children, n }: { children: React.ReactNode; n?: number }) => (
    <h3 className="m-0 mb-1 flex items-center gap-2 px-2 text-[13px] font-extrabold uppercase tracking-[.06em] text-white/45">
      {children}
      {n !== undefined && <span className="rounded-md bg-white/8 px-1.5 py-px text-[11px] tabular-nums text-white/65">{n}</span>}
    </h3>
  );

  const title = mine ? 'Friends' : `${owner.username}’s friends`;
  const count = total - (friends.length - listed.length);

  return (
    <div className="fixed inset-0 z-60">
      <div aria-hidden className={`fd-back ${leaving ? 'out' : ''} absolute inset-0 bg-[rgba(5,4,4,.62)]`} onClick={close} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`fd-panel ${leaving ? 'out' : ''} absolute bottom-0 right-0 top-0 flex w-full max-w-110 flex-col border-l border-white/10 bg-[#141012] text-white shadow-[-30px_0_80px_rgba(0,0,0,.5)]`}
      >
        <header className="flex items-center gap-3 px-7 pb-5 pt-7">
          <h2 className="m-0 flex-1 text-[24px] font-extrabold">
            {title} <span className="text-[17px] font-bold text-white/45 tabular-nums">{count.toLocaleString('en-US')}</span>
          </h2>
          <button type="button" onClick={close} aria-label="Close"
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-white/70 transition-transform duration-200 hover:rotate-90 hover:bg-white/8 hover:text-white motion-reduce:transition-none">
            <Close size={15} />
          </button>
        </header>

        <div className="px-7 pb-5">
          <label className="relative block">
            <span className="sr-only">{mine ? 'Search friends or find people' : `Search ${owner.username}’s friends or find people`}</span>
            <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
                 className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/45">
              <circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" />
            </svg>
            <input
              ref={input}
              value={q}
              maxLength={SEARCH_MAX}
              onChange={e => setQ(e.target.value)}
              placeholder={mine ? 'Search friends or find people' : `Search ${owner.username}’s friends or find people`}
              className="h-12 w-full rounded-[11px] border border-white/14 bg-white/4 pl-10 pr-10 text-[15px] text-white outline-none transition-[border-color,box-shadow] focus:border-[rgba(255,113,113,.6)] focus:shadow-[0_0_0_4px_rgba(255,113,113,.12)]"
            />
            {q && (
              <button type="button" aria-label="Clear search" onClick={() => { setQ(''); input.current?.focus(); }}
                      className="fd-pop absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/12 hover:bg-white/20">
                <Close size={10} />
              </button>
            )}
          </label>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto px-5 pb-8 pt-1 scrollbar-thin">
          {needle ? (
            <>
              <section className="flex flex-col gap-1.5">
                <Head n={matching.length}>{mine ? 'Your friends' : `${owner.username}’s friends`}</Head>
                {matching.length ? <ul className="m-0 flex list-none flex-col p-0">{matching.map((p, i) => row(p, i))}</ul>
                  : <p className="m-0 px-2 py-1.5 text-[15px] leading-relaxed text-white/55">None of {mine ? 'your' : 'their'} friends match “{q.trim()}”.</p>}
              </section>
              <section className="flex flex-col gap-1.5">
                <Head n={people ? strangers.length : undefined}>People</Head>
                {needle.length < SEARCH_MIN ? (
                  <p className="m-0 px-2 py-1.5 text-[15px] leading-relaxed text-white/55">Type one more letter to search everyone.</p>
                ) : searching ? (
                  [0, 1].map(i => (
                    <div key={i} className="flex items-center gap-3.5 px-2.5 py-2.5">
                      <Skeleton w={46} h={46} r={11} delay={i * 0.08} />
                      <div className="flex flex-1 flex-col gap-2"><Skeleton variant="text" w="40%" delay={i * 0.08} /><Skeleton variant="text" w="25%" delay={i * 0.08 + 0.04} /></div>
                    </div>
                  ))
                ) : searchErr ? (
                  <p className="m-0 px-2 py-1.5 text-[15px] text-[#FF9A9A]">{searchErr}</p>
                ) : strangers.length ? (
                  <ul className="m-0 flex list-none flex-col p-0">{strangers.map((p, i) => row(p, i))}</ul>
                ) : (
                  <p className="m-0 px-2 py-1.5 text-[15px] leading-relaxed text-white/55">{matching.some(p => p.username === needle) ? <>Nobody else called “{q.trim()}”. They’re already in your friends above.</> : <>No one called “{q.trim()}” yet. <span aria-hidden>¯\_(ツ)_/¯</span></>}</p>
                )}
              </section>
            </>
          ) : (
            <>
              {mine && suggest.length > 0 && (
                <section className="flex flex-col gap-1.5">
                  <Head>People you may know</Head>
                  <ul className="m-0 flex list-none flex-col p-0">
                    {suggest.map((p, i) =>
                      row(p, i, (
                        <button type="button" aria-label={`Hide ${p.username} from suggestions`}
                                onClick={() => { setSuggest(s => s.filter(x => x.id !== p.id)); void dismissSuggestion(p.id).catch(() => {}); }}
                                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-white/50 opacity-0 hover:bg-white/8 hover:text-white focus-visible:opacity-100 group-hover:opacity-100">
                          <Close size={11} />
                        </button>
                      ))
                    )}
                  </ul>
                </section>
              )}
              <section className="flex flex-col gap-1.5">
                <Head>{mine ? 'All friends' : `${owner.username}’s friends`}</Head>
                {listed.length ? (
                  <ul className="m-0 flex list-none flex-col p-0">{shown.map((p, i) => row(p, i))}</ul>
                ) : (
                  <p className="m-0 px-2 py-1.5 text-[15px] leading-relaxed text-white/55">{mine ? 'No friends yet. Search above to find people.' : 'No friends to show.'}</p>
                )}
                {!showAll && count > 8 && (
                  <button type="button" onClick={() => { setShowAll(true); loadAll(); }}
                          className="mx-2 w-fit cursor-pointer text-[14px] font-bold text-white/70 hover:text-white">
                    Show all {count.toLocaleString('en-US')} ⌄
                  </button>
                )}
              </section>
            </>
          )}
        </div>

        {mine && (
          <footer className="flex items-center gap-3 border-t border-white/8 px-7 py-5">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[16px] font-bold">Invite a friend</span>
              <span className="truncate text-[14px] text-white/55">{profileUrl(myName).replace(/^https:\/\//, '')}</span>
            </span>
            <button type="button" onClick={() => void copy()}
                    className={`h-9 cursor-pointer rounded-[9px] border px-3.5 text-[13px] font-bold ${copied ? 'border-transparent bg-[#16231C] text-[#BFF0D2]' : 'border-white/18 hover:border-white/35'}`}>
              {copied ? '✓ Copied' : 'Copy link'}
            </button>
          </footer>
        )}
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

function RowMenu({ p, open, setOpen, onView, onRemove, onMute, onBlock }: {
  p: Person;
  open: boolean;
  setOpen: (o: boolean) => void;
  onView: () => void;
  onRemove: () => void;
  onMute: () => void;
  onBlock: () => void;
}) {
  const m = useMenu(open, () => setOpen(false));
  const ITEM = 'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-control px-2.5 text-left text-meta font-bold hover:bg-white/8 focus-visible:bg-white/8';
  const I = ({ d }: { d: string }) => (
    <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
  );
  return (
    <span className="relative">
      <button ref={m.trigger} type="button" aria-label={`More for ${p.username}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-white opacity-60 hover:bg-white/8 hover:opacity-100">
        <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
      </button>
      {open && (
        <div ref={m.menu} role="menu" onKeyDown={m.onKeyDown}
             className="fd-menu absolute right-0 top-full z-30 mt-1 flex w-52 flex-col rounded-[10px] border border-white/14 bg-raised p-1.5 shadow-panel">
          <button type="button" role="menuitem" onClick={onView} className={ITEM}><I d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z" /> View profile</button>
          <button type="button" role="menuitem" onClick={onRemove} className={ITEM}><I d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM17 11h6" /> Remove friend</button>
          <button type="button" role="menuitem" onClick={onMute} className={ITEM}><I d={MUTE_ICON} /> Mute {p.username}</button>
          <button type="button" role="menuitem" onClick={onBlock} className={`${ITEM} text-[#FF9A9A]`}><I d={NO_ENTRY_ICON} /> Block {p.username}</button>
        </div>
      )}
    </span>
  );
}
