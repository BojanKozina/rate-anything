import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { Skeleton } from '@/components/Skeleton';
import { FoldSend } from '@/components/FoldSend';
import { Cover } from '@/components/controls';
import { useDialog } from '@/components/overlay';
import { cachedLibrary, errText, fetchLibrary, libraryOwner, matches } from '@/features/library/api';
import { lovedOf } from '@/features/library/love';
import { CORAL, EDGE } from '@/features/media/parts';
import { PANEL } from '@/features/profile/safetyUi';
import { supabase } from '@/lib/supabaseClient';
import { KNOWN, NOTE_MAX, leaveFriends, leaveIdeas, leaveTitle, takeBack, whyThese } from './data';
import type { FriendRow, Ideas, LeaveAsk } from './data';
import { Face, useSay } from './parts';

const INPUT = 'mt-2 h-11 [@media(max-height:700px)]:h-10 w-full rounded-control border border-ink/20 bg-sunk px-[13px] text-[16px] text-ink outline-none! transition-colors placeholder:text-ink/50 focus:border-coral';

/** The dialog, then the message with its Undo. `onDone` once neither is left on screen. */
export default function LeaveSomething({ ask, onDone }: { ask: LeaveAsk; onDone: () => void }) {
  const [sent, setSent] = useState(false);
  const { say, toast } = useSay();
  const shown = useRef(false);
  useEffect(() => {
    if (toast) shown.current = true;
    else if (shown.current && sent) onDone();
  }, [toast, sent, onDone]);

  if (sent) return toast;
  return (
    <LeaveDialog
      ask={ask}
      onClose={onDone}
      onLate={text => {
        setSent(true);
        say({ text });
      }}
      onSent={(id, title, name) => {
        setSent(true);
        say({
          text: `Left ${title} for ${name}`,
          undo: () => void takeBack(id).then(() => say(null), e => say({ text: errText(e, 'Could not undo that.') }))
        });
      }}
    />
  );
}

/** From a friend it suggests titles; from a title it asks which friend. */
function LeaveDialog({ ask, onClose, onLate, onSent }: { ask: LeaveAsk; onClose: () => void; /** It failed after the dialog was closed. */ onLate: (text: string) => void; onSent: (id: number, title: string, name: string) => void }) {
  const navigate = useNavigate();
  const button = useRef<HTMLButtonElement>(null);
  /** It is on their shelf, and the plane is still in the air. */
  const left = useRef<() => void>(undefined);
  const landed = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(landed.current), []);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** Closed while it was on its way: out of sight, but it still says how it went. */
  const [hidden, setHidden] = useState(false);
  const away = useRef(false);
  const close = () => {
    if (left.current) return left.current();
    if (!busy) return onClose();
    away.current = true;
    setHidden(true);
  };
  const panel = useDialog(!hidden, close);
  const fixed = ask.media;
  const [friends, setFriends] = useState<FriendRow[] | null>(null);
  const [friend, setFriend] = useState(ask.friend ?? null);
  const [ideas, setIdeas] = useState<Record<string, Ideas>>({});
  const [ready, setReady] = useState(false);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<number | null>(null);
  const [note, setNote] = useState('');

  useEffect(() => {
    let alive = true;
    const fail = (e: unknown) => alive && setError(errText(e, 'Could not load this. Close it and try again.'));
    if (!ask.friend)
      leaveFriends(fixed?.id ?? null).then(rows => {
        if (!alive) return;
        setFriends(rows);
        const free = rows.filter(r => !r.why);
        // the suggestions are for somebody, so those start with the first; a title in hand waits to be told who
        if (free.length && (!fixed || free.length === 1)) setFriend(free[0]);
      }).catch(fail);
    void supabase.auth.getSession()
      .then(({ data }) => fetchLibrary(data.session?.user.id ?? libraryOwner()))
      .then(() => alive && setReady(true)).catch(fail);
    return () => {
      alive = false;
    };
    // asked once: the dialog is opened anew for another friend or title
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const id = friend?.id;
  const got = id ? ideas[id] : undefined;
  useEffect(() => {
    if (!id || fixed || got) return;
    let alive = true;
    leaveIdeas(id)
      .then(a => alive && setIdeas(m => ({ ...m, [id]: a })))
      .catch(e => alive && setError(errText(e, 'Could not load this. Close it and try again.')));
    return () => {
      alive = false;
    };
  }, [id, fixed, got]);

  const shelf = ready ? cachedLibrary() : [];
  const needle = q.trim().toLowerCase();
  const pool = !got || !ready ? null
    : needle
      ? shelf.filter(i => matches(i.search, needle) && !got.skip.includes(i.mediaId)).sort((a, b) => b.rating - a.rating).slice(0, 6)
      : got.ideas.flatMap(x => shelf.find(i => i.mediaId === x) ?? []);
  const title = fixed ?? (() => {
    const hit = pool?.find(i => i.mediaId === picked);
    return hit && { id: hit.mediaId, title: hit.title, type: hit.type, cover: hit.cover };
  })();
  const can = !!friend && !!title;
  const alone = friends?.length === 0;

  const send = async () => {
    if (!can) return;
    setBusy(true);
    setError('');
    try {
      const id = await leaveTitle(friend.id, title.id, note);
      left.current = () => onSent(id, title.title, friend.username);
      if (away.current) left.current();
    } catch (e) {
      if (away.current) onLate(errText(e, `Could not leave ${title.title} for ${friend.username}.`));
      setError(errText(e, 'Could not leave that. Try again.'));
      setBusy(false);
      throw e;
    }
  };

  if (hidden) return null;
  const name = friend?.username ?? '';
  const heading = fixed ? `Leave ${fixed.title} for a friend` : ask.friend ? `Leave something for ${name}` : 'Leave something for a friend';
  const none = needle
    ? `Nothing on your shelf matches “${q.trim().slice(0, 30)}”, or ${name} already has it.`
    : lovedOf(shelf).length
      ? `${name} has finished everything you love.`
      : 'Titles you rate 4 stars or more show up here.';

  return createPortal(
    <div className="fixed inset-x-0 bottom-0 top-7 z-70 flex items-center justify-center p-6">
      <div aria-hidden onClick={close} className="absolute inset-0 bg-[rgba(9,7,8,.7)]" />
      <div ref={panel} role="dialog" aria-modal="true" aria-label={heading} tabIndex={-1} className={`${PANEL} w-160 [@media(max-height:700px)]:gap-3! [@media(max-height:700px)]:px-6! [@media(max-height:700px)]:py-4!`}>
        <div className="flex items-center gap-4.5">
          {fixed && <Cover src={fixed.cover} alt={fixed.title} className="h-20 w-15 shrink-0 rounded-[5px]" />}
          <h2 className="line-clamp-2 text-[26px] font-bold leading-[1.25] tracking-[-0.015em] [overflow-wrap:anywhere]">{heading}</h2>
        </div>

        {alone ? (
          <p className="text-[16px] leading-normal text-ink/72">Nobody here yet. Add a friend first, then you can leave things on their shelf.</p>
        ) : (
          <>
            {!ask.friend && (
              <Radios label="Friend" className="grid max-h-60 shrink-0 grid-cols-5 gap-2 overflow-y-auto scrollbar-thin">
                {!friends && [0, 1, 2, 3, 4].map(i => <Skeleton key={i} h={88} delay={i * 0.05} />)}
                {friends?.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={p.id === id}
                    disabled={!!p.why}
                    tabIndex={p.id === (id ?? friends.find(f => !f.why)?.id) ? 0 : -1}
                    onClick={() => { setFriend(p); setPicked(null); setError(''); }}
                    className={`flex min-w-0 cursor-pointer flex-col items-center gap-[7px] rounded-control border-2 px-1.5 pb-[9px] pt-3 [@media(max-height:700px)]:flex-row [@media(max-height:700px)]:flex-wrap [@media(max-height:700px)]:justify-center [@media(max-height:700px)]:py-1.5 not-disabled:hover:bg-overlay disabled:cursor-default disabled:opacity-42 ${p.id === id ? 'border-coral' : 'border-transparent'}`}
                  >
                    <span className="[@media(max-height:700px)]:scale-80"><Face p={p} size={42} /></span>
                    <b className="max-w-full truncate text-[14px]">{p.username}</b>
                    {p.why && <small className="-mt-1 text-[13px] font-semibold text-ink/70">{p.why === 'left' ? 'Already left' : KNOWN[fixed!.type]}</small>}
                  </button>
                ))}
              </Radios>
            )}

            {!fixed && (
              <div>
                <p className="mb-3 min-h-10.5 text-[15px] [@media(max-height:700px)]:mb-2 leading-[1.4] text-ink/62">{got && whyThese(name, got)}</p>
                {pool && !pool.length ? (
                  <p className="my-4 text-[15px]">{none}</p>
                ) : (
                  <Radios label="Title" className="grid grid-cols-6 gap-3 [@media(max-height:700px)]:gap-2.5 [@media(max-height:700px)]:px-12">
                    {!pool && [0, 1, 2, 3, 4, 5].map(i => <Skeleton key={i} h={110} delay={i * 0.05} />)}
                    {pool?.map((x, i) => {
                      const on = x.mediaId === title?.id;
                      return (
                        <button key={x.mediaId} type="button" role="radio" aria-checked={on} aria-label={x.title} title={x.title} tabIndex={on || (!title && !i) ? 0 : -1}
                          onClick={() => { setPicked(x.mediaId); setError(''); }} className={`min-w-0 cursor-pointer rounded-md text-left transition-opacity ${title && !on ? 'opacity-45 hover:opacity-100 focus-visible:opacity-100' : ''}`}>
                          <Cover src={x.cover} alt={x.title} className={`aspect-3/4 w-full rounded-md ${on ? 'outline-2 outline-offset-3 outline-coral' : ''}`} />
                          <span className="mt-2 block truncate text-[13px] font-bold">{x.title}</span>
                        </button>
                      );
                    })}
                  </Radios>
                )}
                <input type="text" value={q} maxLength={100} onChange={e => { setQ(e.target.value); setPicked(null); }}
                  placeholder="Search your shelf" aria-label="Search your shelf" className={`${INPUT} font-semibold mt-4 [@media(max-height:700px)]:mt-2.5`} />
              </div>
            )}

            <label className="block text-[14px] font-bold text-ink/72">
              Note (optional)
              <input type="text" value={note} maxLength={NOTE_MAX} onChange={e => setNote(e.target.value)} placeholder="Why this one?"
                onKeyDown={e => { if (e.key === 'Enter') button.current?.click(); }} className={`${INPUT} handwritten placeholder:font-sans placeholder:font-semibold`} />
            </label>
          </>
        )}

        {error && <p role="alert" className="text-[14px] text-coral-soft">{error}</p>}
        <div className="flex justify-end gap-2.5">
          <button type="button" onClick={close} className={EDGE}>{busy ? 'Close' : 'Cancel'}</button>
          {alone ? (
            <button type="button" onClick={() => { onClose(); navigate('/profile', { state: { friends: true } }); }} className={CORAL}>Find friends</button>
          ) : (
            <FoldSend ref={button} label={friend ? `Leave it for ${name}` : 'Leave it'} pendingLabel="Sending" successLabel="Left" retryLabel="Try again" disabled={!can && !busy} about={`${id}:${title?.id}`}
              onSend={send} onSuccess={() => { landed.current = setTimeout(() => left.current?.(), 600); }} />
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

/** One stop for Tab; the arrows walk and choose, as in any radio group. */
function Radios({ label, className, children }: { label: string; className: string; children: React.ReactNode }) {
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    if (!by || !all.length) return;
    e.preventDefault();
    const to = all[(all.indexOf(document.activeElement as HTMLButtonElement) + by + all.length) % all.length];
    to.focus();
    to.click();
  };
  return <div role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className={className}>{children}</div>;
}
