/**
 * Notifications.
 *
 * Nothing is stored except what you have read and what you have dismissed: the
 * notices themselves are worked out from pending follows, friends' shelves and your
 * own streak each time the page opens. That means there is no log to fall out of
 * step with reality, and a type can be switched off by simply not asking.
 */
import { LINK, SMALL } from '@/components/controls';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { openedHere } from '@/features/library/menuTag';
import { useDialog } from '@/components/overlay';
import { Gear } from '@/components/icons';
import { EDGE } from '@/features/media/parts';
import { Skeleton } from '@/components/Skeleton';
import { openAdd } from '@/app/layout/openAdd';
import { errText } from '@/features/library/api';
import { acceptFriend, dropFriend } from '@/features/profile/api';
import { cachedFeed, clearFeedCache, dismiss, dismissAll, FEED_CHANGED, fetchFeed, markRead, restore, restoreAll } from './api';
import type { Feed } from './api';
import type { Note } from './data';
import { Empty, Row, TABS, Toast, useNow } from './parts';
import type { Tab } from './parts';

/** How long Undo lasts: longer for a request than for a dismiss. */
const DECLINE_MS = 5000;
const DISMISS_MS = 4500;

/**
 * Notifications as a panel over whatever screen you are on, opened from the top bar's
 * bell: checking them is a glance, and a whole page meant leaving and coming back.
 */
export default function NotificationsPage({ onClose = () => {} }: { onClose?: () => void }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const panel = useDialog(true, onClose);
  const [feed, setFeed] = useState<Feed | null>(cachedFeed);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>(feed ? 'ready' : 'loading');
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('all');
  const [toast, setToast] = useState<{ text: string; ms: number; undo?: () => void } | null>(null);
  /** Dismissed here and now, so the row goes before the write lands. */
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());

  // the relative times on every row go stale as you sit here
  useNow(state === 'ready');

  /** The message on screen: `end` is what waits for its Undo to be out of reach. */
  const said = useRef<{ ms: number; end?: () => void } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const drop = useCallback(() => {
    clearTimeout(toastTimer.current);
    const was = said.current;
    said.current = null;
    setToast(null);
    was?.end?.();
  }, []);
  // closing inside the Undo window is not an undo: the request is still turned down
  useEffect(() => drop, [drop]);

  /** Runs down only while nobody is on the message, so there is time to reach Undo. */
  const hold = (on: boolean) => {
    clearTimeout(toastTimer.current);
    if (!on && said.current) toastTimer.current = setTimeout(drop, said.current.ms);
  };
  const say = (text: string, ms: number, undo?: () => void, end?: () => void) => {
    const keys = !!undo && !!document.activeElement?.matches(':focus-visible');
    drop();
    said.current = { ms, end };
    setToast({
      text, ms,
      undo: undo && (() => {
        said.current = null;
        drop();
        undo();
      })
    });
    hold(false);
    // the row that was in use has gone: the keyboard moves on to Undo
    if (keys) requestAnimationFrame(() => document.activeElement === document.body && panel.current?.querySelector<HTMLElement>('[data-toast] button')?.focus());
  };

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setState('loading');
    try {
      setFeed(await fetchFeed(quiet));
      setState('ready');
    } catch (e) {
      setError(errText(e, 'Could not load your notifications.'));
      setState('error');
    }
  }, []);

  const fetched = useRef(false);
  useEffect(() => {
    if (fetched.current) return;
    fetched.current = true;
    void load(!!feed);
  }, [load, feed]);

  // Keep an open Notifications dialog synced when Realtime events arrive.
  useEffect(() => {
    const onFeedChanged = () => void load(true);
    window.addEventListener(FEED_CHANGED, onFeedChanged);
    return () => window.removeEventListener(FEED_CHANGED, onFeedChanged);
  }, [load]);

  const me = feed?.me ?? '';
  /** Everything still on screen: dismissed rows and answered requests are gone. */
  const live = useMemo(
    () => (feed?.notes ?? []).filter(n => !gone.has(n.key)),
    [feed, gone]
  );
  const settled = live.filter(n => n.kind !== 'request');
  const shown = live.filter(n => tab === 'all' || n.tab === tab);
  const unread = settled.some(n => !n.read);

  const touch = (keys: string[]) => {
    if (!keys.length) return;
    setFeed(f => (f ? { ...f, notes: f.notes.map(n => (keys.includes(n.key) ? { ...n, read: true } : n)) } : f));
    void markRead(me, keys).then(clearFeedCache).catch(() => {});
  };

  const open = (note: Note) => {
    if (!note.read && note.kind !== 'request') touch([note.key]);
    if ((note.kind === 'accepted' || note.kind === 'request') && note.who) return (navigate(`/@${note.who.username}`), onClose());
    if (note.kind === 'left') return (navigate('/left', { state: { media: note.media?.id } }), onClose());
    if (note.addon) return (navigate(`/addons/${note.addon.id}/t/${encodeURIComponent(note.addon.item)}`), onClose());
    if (note.media) {
      const to = `/${note.media.type}s/${note.media.id}`;
      if (to !== pathname) navigate(to, { state: openedHere() });
      return onClose();
    }
    onClose();
    openAdd();
  };

  /** Shown at once; if the save fails, `back` puts it as it was and the panel says so. */
  const save = (work: Promise<unknown>, back: () => void) =>
    void work.then(clearFeedCache, e => {
      back();
      say(errText(e, 'That did not save.'), DISMISS_MS);
    });

  const hide = (note: Note) => {
    const away = () => setGone(g => new Set(g).add(note.key));
    away();
    say('Notification dismissed', DISMISS_MS, () => {
      back(note.key);
      save(restore(me, note.key), away);
    });
    save(dismiss(me, note.key), () => back(note.key));
  };

  const back = (key: string) => setGone(g => new Set([...g].filter(k => k !== key)));

  const accept = async (note: Note) => {
    if (!note.who) return;
    setGone(g => new Set(g).add(note.key));
    try {
      await acceptFriend(me, note.who.id);
      clearFeedCache();
      say(`You and ${note.who.username} are friends`, DISMISS_MS);
    } catch (e) {
      back(note.key);
      say(errText(e, 'Could not accept that.'), DISMISS_MS);
    }
  };

  /** Nothing is written until the message is gone: Undo has to be able to call it all off. */
  const ignore = (note: Note) => {
    if (!note.who) return;
    const them = note.who.id;
    setGone(g => new Set(g).add(note.key));
    say('Request ignored', DECLINE_MS, () => back(note.key), () =>
      save(dropFriend(me, them), () => back(note.key)));
  };

  /** Friend requests stay: they wait on an answer, not on being read. */
  const clearAll = () => {
    const keys = settled.map(n => n.key);
    const away = () => setGone(g => new Set([...g, ...keys]));
    const all = () => setGone(g => new Set([...g].filter(k => !keys.includes(k))));
    away();
    say(`${keys.length} ${keys.length === 1 ? 'notification' : 'notifications'} cleared`, DISMISS_MS, () => {
      all();
      save(restoreAll(me, keys), away);
    });
    save(dismissAll(me, keys), all);
  };

  const paused = feed?.prefs.paused;
  const groups = ([['New', shown.filter(n => !n.read)], ['Earlier', shown.filter(n => n.read)]] as const).filter(g => g[1].length);

  return (
    <>
      {/* the screen stays visible behind; a click on it closes the panel */}
      <div aria-hidden className="fixed inset-x-0 bottom-0 top-[calc(28px+var(--bar-h))] z-40 bg-[rgba(9,7,8,.7)] motion-safe:animate-[pop_.2s_ease-out]" onClick={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Notifications"
        className="fixed right-6 top-[calc(28px+var(--bar-h)+4px)] z-50 flex h-[min(600px,calc(100vh-28px-var(--bar-h)-24px))] w-[min(500px,calc(100vw-32px))] origin-[85%_0] flex-col rounded-panel border border-ink/14 bg-[#161213] text-ink motion-safe:animate-[pop_.24s_cubic-bezier(.22,.9,.24,1)]"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-ink/10 pb-4 pl-6 pr-4.5 pt-4.5">
          <h2 className="text-[26px] font-bold tracking-[-0.02em]">Notifications</h2>
          <button type="button" aria-label="Notification settings" onClick={() => { navigate('/settings/notifications'); onClose(); }}
                  className={`${EDGE} flex w-10 items-center justify-center px-0!`}><Gear size={19} /></button>
        </header>
        <div className="flex shrink-0 items-center gap-2 px-6 py-3.5">
          <div role="group" aria-label="Show" className="flex gap-2">
            {TABS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}
                      className={`${SMALL} ${tab === key ? 'border-ink bg-ink text-[#151213]' : ''}`}>{label}</button>
            ))}
          </div>
          <span className="ml-auto flex gap-3.5">
            {unread && <button type="button" onClick={() => touch(settled.filter(n => !n.read).map(n => n.key))} className={`${LINK} text-[13px]!`}>Mark all read</button>}
            {settled.length > 0 && <button type="button" onClick={clearAll} className={`${LINK} text-[13px]!`}>Clear</button>}
          </span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3.5 pb-4 scrollbar-thin">
          {state === 'loading' ? (
            [0, 1, 2, 3].map(i => (
              <div key={i} className="flex items-center gap-3.5 p-2.5">
                <Skeleton variant="circle" w={44} delay={i * 0.08} />
                <div className="flex flex-1 flex-col gap-2"><Skeleton variant="text" w="75%" delay={i * 0.08} /><Skeleton variant="text" w="30%" delay={i * 0.08} /></div>
              </div>
            ))
          ) : state === 'error' ? (
            <Empty mark="!" title="Couldn’t load these" body={error}>
              <button type="button" onClick={() => void load()} className={`${EDGE} mt-2`}>Try again</button>
            </Empty>
          ) : paused ? (
            <Empty title="Notifications are paused" body="Turn them back on in notification settings." />
          ) : !groups.length ? (
            <Empty title={tab === 'requests' ? 'No requests waiting' : 'You’re all caught up'}
                   body="Friend requests, likes, friends rating things you have and new releases show up here." />
          ) : groups.map(([name, notes]) => (
            <section key={name} aria-label={name}>
              <h3 className="mx-2.5 mb-1.5 mt-3.5 text-[14px] font-bold text-ink/60">{name}</h3>
              {notes.map(n => (
                <Row key={n.key} note={n} onOpen={() => open(n)} onDismiss={() => hide(n)}
                     onAccept={() => void accept(n)} onIgnore={() => ignore(n)}
                     onRepost={() => {
                       if (!n.read) touch([n.key]);
                       if (n.media) navigate(`/${n.media.type}s/${n.media.id}`, { state: { ...openedHere(), repost: true } });
                       onClose();
                     }} />
              ))}
            </section>
          ))}
        </div>
        {/* inside the panel, or Tab could never get to Undo */}
        {toast && <Toast text={toast.text} onUndo={toast.undo} ms={toast.ms} onClose={drop} onHold={hold} />}
      </div>
    </>
  );
}
