/**
 * Notifications.
 *
 * Nothing is stored except what you have read and what you have dismissed: the
 * notices themselves are worked out from pending follows, friends' shelves and your
 * own streak each time the page opens. That means there is no log to fall out of
 * step with reality, and a type can be switched off by simply not asking.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { GHOST } from '@/components/controls';
import { useDialog } from '@/components/overlay';
import { openAdd } from '@/app/layout/LiquidAdd';
import { errText } from '@/features/library/api';
import { acceptFriend, dropFriend } from '@/features/profile/api';
import { cachedFeed, clearFeedCache, dismiss, dismissAll, FEED_CHANGED, fetchFeed, markRead, restore, restoreAll, savePrefs } from './api';
import type { Feed } from './api';
import { ALL_ON, group } from './data';
import type { Note, Prefs } from './data';
import { EMPTY, Empty, RequestCard, Row, Settings, SettingsButton, Tabs, Toast, useNow } from './parts';
import type { Tab } from './parts';

/** How long Undo lasts: longer for a decline than for a dismiss. */
const DECLINE_MS = 5000;
const DISMISS_MS = 4500;
const HEAD_BTN = 'h-8 cursor-pointer rounded-control border border-white/16 px-3 text-meta font-bold text-white/85 hover:border-white/30 hover:bg-white/6';

/**
 * Notifications as a panel over whatever screen you are on, opened from the top bar's
 * bell: checking them is a glance, and a whole page meant leaving and coming back.
 */
export default function NotificationsPage({ onClose = () => {} }: { onClose?: () => void }) {
  const navigate = useNavigate();
  const panel = useDialog(true, onClose);
  const [feed, setFeed] = useState<Feed | null>(cachedFeed);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>(feed ? 'ready' : 'loading');
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('all');
  const [gear, setGear] = useState(false);
  /** Asking before Clear all: it takes every notice on screen with it. */
  const [clearing, setClearing] = useState(false);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  /** What the buttons have done to a request since the page loaded. */
  const [answered, setAnswered] = useState<Record<string, 'accepted' | 'declined'>>({});
  /** Dismissed here and now, so the row goes before the write lands. */
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());

  // the relative times on every row go stale as you sit here
  useNow(state === 'ready');

  const timers = useRef<Map<string, { timer: ReturnType<typeof setTimeout>; run: () => void }>>(new Map());
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      // closing inside the Undo window is not an undo: the decline still goes through
      timers.current.forEach(p => {
        clearTimeout(p.timer);
        p.run();
      });
      clearTimeout(toastTimer.current);
    },
    []
  );

  const say = (text: string, ms: number, undo?: () => void) => {
    setToast({ text, undo });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), ms);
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
  const prefs = feed?.prefs ?? ALL_ON;

  /** Everything still on screen: dismissed rows and answered requests drop out. */
  const live = useMemo(
    () => (feed?.notes ?? []).filter(n => !gone.has(n.key)),
    [feed, gone]
  );
  // A declined request stays on screen, greyed, until its five seconds are up: that
  // card is the only place Undo lives.
  const requests = live.filter(n => n.kind === 'request');
  const settled = live.filter(n => n.kind !== 'request');
  const shown = settled.filter(n => (tab === 'all' ? true : tab === 'requests' ? n.tab === 'requests' : n.tab === 'activity'));

  // an answered request is no longer waiting on you, even while its card stays up
  const waiting = (n: Note) => (n.kind === 'request' ? !answered[n.key] : !n.read);
  const counts: Record<Tab, number> = {
    all: live.filter(waiting).length,
    requests: live.filter(n => n.tab === 'requests' && waiting(n)).length,
    activity: settled.filter(n => n.tab === 'activity' && !n.read).length
  };
  const unread = settled.some(n => !n.read);

  const touch = (keys: string[]) => {
    if (!keys.length) return;
    setFeed(f => (f ? { ...f, notes: f.notes.map(n => (keys.includes(n.key) ? { ...n, read: true } : n)) } : f));
    void markRead(me, keys).then(clearFeedCache).catch(() => {});
  };

  const open = (note: Note) => {
    if (!note.read) touch([note.key]);
    if (note.kind === 'accepted' && note.who) return (navigate(`/@${note.who.username}`), onClose());
    if (note.media) return (navigate(`/${note.media.type}s/${note.media.id}`), onClose());
    onClose();
    openAdd();
  };

  const hide = (note: Note) => {
    setGone(g => new Set(g).add(note.key));
    void dismiss(me, note.key).then(clearFeedCache).catch(() => {});
    say('Notification dismissed', DISMISS_MS, () => {
      setGone(g => {
        const next = new Set(g);
        next.delete(note.key);
        return next;
      });
      void restore(me, note.key).then(clearFeedCache).catch(() => {});
      setToast(null);
    });
  };

  const accept = async (note: Note) => {
    if (!note.who) return;
    setAnswered(a => ({ ...a, [note.key]: 'accepted' }));
    try {
      await acceptFriend(me, note.who.id);
      clearFeedCache();
      say(`You and ${note.who.username} are now friends`, DISMISS_MS);
    } catch (e) {
      setAnswered(a => {
        const next = { ...a };
        delete next[note.key];
        return next;
      });
      say(errText(e, 'Could not accept that.'), DISMISS_MS);
    }
  };

  /** Nothing is written for five seconds: Undo has to be able to call it all off. */
  const decline = (note: Note) => {
    if (!note.who) return;
    const them = note.who.id;
    setAnswered(a => ({ ...a, [note.key]: 'declined' }));
    const run = () => void dropFriend(me, them).then(clearFeedCache).catch(() => {});
    const timer = setTimeout(() => {
      timers.current.delete(note.key);
      setGone(g => new Set(g).add(note.key));
      run();
    }, DECLINE_MS);
    timers.current.set(note.key, { timer, run });
  };

  const undoDecline = (note: Note) => {
    clearTimeout(timers.current.get(note.key)?.timer);
    timers.current.delete(note.key);
    setAnswered(a => {
      const next = { ...a };
      delete next[note.key];
      return next;
    });
  };

  /** Friend requests stay: they wait on an answer, not on being read. */
  const clearAll = () => {
    const keys = settled.map(n => n.key);
    setClearing(false);
    setGone(g => new Set([...g, ...keys]));
    void dismissAll(me, keys).then(clearFeedCache).catch(() => {});
    say(`${keys.length} ${keys.length === 1 ? 'notification' : 'notifications'} cleared`, DISMISS_MS, () => {
      setGone(g => new Set([...g].filter(k => !keys.includes(k))));
      void restoreAll(me, keys).then(clearFeedCache).catch(() => {});
      setToast(null);
    });
  };

  const change = (next: Prefs) => {
    const before = prefs;
    setFeed(f => (f ? { ...f, prefs: next } : f));
    // a type switched off has to stop showing at once, which means asking again
    void savePrefs(me, next)
      .then(() => {
        clearFeedCache();
        return load(true);
      })
      .catch(e => {
        // the switch must not claim a setting that was never saved
        setFeed(f => (f ? { ...f, prefs: before } : f));
        say(errText(e, 'Could not save that.'), DISMISS_MS);
      });
  };

  const body = () => {
    if (state === 'loading') return <p className="mt-16 text-center text-body text-white/55">Loading…</p>;
    if (state === 'error') {
      return (
        <div className="mt-16 flex flex-col items-center gap-3 text-center">
          <p className="text-body text-coral-soft">{error}</p>
          <button type="button" onClick={() => void load()} className={GHOST}>
            Try again
          </button>
        </div>
      );
    }

    const withRequests = tab !== 'activity' && requests.length > 0;
    if (!withRequests && !shown.length) return <Empty {...EMPTY[tab]} />;

    return (
      <>
        {withRequests && (
          <section className="flex flex-col gap-3">
            <h2 className="text-lead font-extrabold">Friend requests</h2>
            {requests.map(n => (
              <RequestCard
                key={n.key}
                note={n}
                state={answered[n.key] ?? 'open'}
                onAccept={() => void accept(n)}
                onDecline={() => decline(n)}
                onUndo={() => undoDecline(n)}
                onProfile={() => n.who && navigate(`/@${n.who.username}`)}
              />
            ))}
          </section>
        )}

        {group(shown).map(({ bucket, notes }) => (
          <section key={bucket} className="flex flex-col gap-1">
            <h2 className="mb-1 text-lead font-extrabold">{bucket}</h2>
            {notes.map(n => (
              <Row key={n.key} note={n} onOpen={() => open(n)} onDismiss={() => hide(n)}
                   onRepost={() => {
                     if (!n.read) touch([n.key]);
                     if (n.media) navigate(`/${n.media.type}s/${n.media.id}`, { state: { repost: true } });
                     onClose();
                   }} />
            ))}
          </section>
        ))}
      </>
    );
  };

  return (
    <>
      {/* the screen stays visible behind; a click on it closes the panel */}
      <div aria-hidden className="fixed inset-0 z-40 bg-scrim/45" onClick={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Notifications"
        className="fixed right-6 top-[calc(28px+var(--bar-h)+8px)] z-50 flex h-[min(540px,calc(100vh-28px-var(--bar-h)-24px))] w-[min(460px,calc(100vw-48px))] flex-col rounded-panel border border-white/12 bg-panel text-white shadow-panel"
      >
        <header className="flex shrink-0 items-center gap-2.5 border-b border-white/8 px-5 pb-3 pt-4">
          <h2 className="flex-1 text-title font-extrabold">Notifications</h2>
          {unread && (
            <button type="button" onClick={() => touch(settled.filter(n => !n.read).map(n => n.key))} className={HEAD_BTN}>
              Mark all read
            </button>
          )}
          {settled.length > 0 && (
            <button type="button" onClick={() => setClearing(true)} aria-expanded={clearing} className={HEAD_BTN}>
              Clear all
            </button>
          )}
          <span className="relative">
            <SettingsButton onClick={() => setGear(g => !g)} />
            {gear && <Settings prefs={prefs} onChange={change} onClose={() => setGear(false)} />}
          </span>
        </header>
        <div className="shrink-0 border-b border-white/6 px-5 py-3">
          <Tabs tab={tab} onTab={setTab} counts={counts} />
        </div>
        {clearing && (
          <div role="alertdialog" aria-label="Clear all notifications?" className="flex shrink-0 items-center gap-3 border-b border-white/8 bg-white/4 px-5 py-3">
            <p className="flex-1 text-meta text-white/80">
              Clear {settled.length} {settled.length === 1 ? 'notification' : 'notifications'}? Friend requests stay.
            </p>
            <button type="button" autoFocus onClick={() => setClearing(false)} className={HEAD_BTN}>
              Cancel
            </button>
            <button type="button" onClick={clearAll} className="h-8 cursor-pointer rounded-control bg-coral px-3 text-meta font-bold text-ink-inverse hover:bg-coral-hover">
              Clear
            </button>
          </div>
        )}
        <div className="np-body flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 py-4 scrollbar-thin">
          {body()}
        </div>
      </div>

      {toast && <Toast text={toast.text} onUndo={toast.undo} onClose={() => setToast(null)} />}
    </>
  );
}
