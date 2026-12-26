/**
 * The full-page errors: 404, private profile, 500, 429, 503, no connection, suspended
 * and update needed. Each is the living shelf with words and actions under it.
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { swatchOf } from '@/features/profile/data';
import { useNet } from '@/lib/netStatus';
import { getRemember, reachable } from '@/lib/supabaseClient';
import { checkAndInstallUpdate } from '@/lib/version';
import { Digits, Mug, Rope, Shelf, Snow } from './shelf';

const BIG = 'inline-flex h-15 cursor-pointer items-center justify-center gap-2.5 whitespace-nowrap rounded-panel px-7.5 text-[18px] font-bold no-underline transition-colors max-[1180px]:h-12.5 max-[1180px]:text-[16px]';
const MAIN = `${BIG} min-w-55 bg-coral text-ink-inverse hover:bg-coral-hover disabled:cursor-default disabled:bg-[#3a2325] disabled:text-[#ffb3b3]`;
const SIDE = `${BIG} border border-ink/20 text-ink hover:border-ink/50`;

export const Spin = () => <span aria-hidden className="h-4.5 w-4.5 shrink-0 animate-spin rounded-full border-3 border-current border-r-transparent motion-reduce:animate-none" />;

function ErrorPage({ shelf, title, line, facts, fine, children }: {
  shelf: ReactNode;
  title: string;
  line: string;
  facts?: ReactNode;
  /** Small print under the buttons. */
  fine?: string;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  // the main action takes focus, so Enter does the obvious thing
  useEffect(() => root.current?.querySelector<HTMLButtonElement>('[data-main]')?.focus({ preventScroll: true }), []);
  return (
    <div ref={root} className="flex min-h-full w-full flex-col items-center bg-ground pt-6.5 text-ink [@media(max-height:728px)]:pt-2.5">
      {shelf}
      <div className="flex flex-col items-center px-6 pb-27 pt-10.5 text-center [@media(max-height:728px)]:pb-7 [@media(max-height:728px)]:pt-6.5">
        <h1 aria-live="polite" className="text-[min(58px,7.5vw)] font-bold leading-[1.04] tracking-[-0.035em]">{title}</h1>
        <p aria-live="polite" className="mt-4 max-w-150 whitespace-pre-line text-[18px] leading-normal text-ink/74 [overflow-wrap:anywhere] [@media(max-height:728px)]:mt-2.5 [@media(max-height:728px)]:text-[16px]">{line}</p>
        {facts}
        <div className="mt-7.5 flex flex-wrap justify-center gap-3 [@media(max-height:728px)]:mt-5">{children}</div>
        {fine && <p aria-live="polite" className="mt-5 text-[14px] text-ink/60">{fine}</p>}
      </div>
    </div>
  );
}

function HomeButton({ main = true }: { main?: boolean }) {
  const navigate = useNavigate();
  return <button type="button" data-main={main || undefined} onClick={() => navigate('/home', { replace: true })} className={main ? MAIN : SIDE}>Back home</button>;
}

// ---------------------------------------------------------------------------- 404

export function NotFound() {
  return (
    <ErrorPage title="This one’s not on the shelf" line="The page may have moved, or the link is broken." shelf={<Shelf scene="404"><Digits n="404" /></Shelf>}>
      <HomeButton />
    </ErrorPage>
  );
}

// ---------------------------------------------------------------- private profile

export function Forbidden({ who, pending = false, onAdd }: {
  who: { username: string; colour: string | null };
  pending?: boolean;
  onAdd?: () => Promise<void>;
}) {
  const [sent, setSent] = useState(pending);
  const [aside, setAside] = useState(false);
  const [err, setErr] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const add = async () => {
    setErr('');
    setSent(true);
    setAside(true);
    timer.current = setTimeout(() => setAside(false), 1700);
    try {
      await onAdd?.();
    } catch {
      setSent(false);
      setErr('That request didn’t go through. Try again.');
    }
  };

  return (
    <ErrorPage
      title={`${who.username}’s shelf is private`}
      line={err || (sent ? `Request sent. The bouncer steps aside once ${who.username} says yes.` : 'The bouncer only lets friends through.')}
      shelf={
        <Shelf scene="private" phase={aside ? 'open' : ''}>
          <span className="es-face" style={{ background: swatchOf(who.username, who.colour)[2] }}>{who.username[0]?.toUpperCase()}</span>
          <Rope />
        </Shelf>
      }
    >
      <button type="button" data-main onClick={() => void add()} disabled={sent} className={MAIN}>{sent ? 'Request sent' : 'Add friend'}</button>
      <HomeButton main={false} />
    </ErrorPage>
  );
}

// ---------------------------------------------------------------------------- 500

/** How long the books stand after Try again: the stand-up (.7s + stagger) and a beat upright. */
const STAND_MS = 1500;

/** `onRetry` re-asks for the page; resolving false means it failed again, or that the page takes this down itself once it worked. */
export function ServerError({ onRetry }: { onRetry: () => Promise<boolean> }) {
  const { offline } = useNet();
  const [down, setDown] = useState(false);
  const [again, setAgain] = useState(false);
  const [trying, setTrying] = useState(false);
  // one frame standing, so the fall has somewhere to start from
  useEffect(() => {
    const t = setTimeout(() => setDown(true), 650);
    return () => clearTimeout(t);
  }, []);

  const retry = async () => {
    if (trying) return;
    setTrying(true);
    setDown(false);
    // asked at once, but a failure waits until the books are back up (~1s) before they fall again
    const [ok] = await Promise.all([onRetry().catch(() => false), new Promise(r => setTimeout(r, STAND_MS))]);
    if (!ok) {
      setTrying(false);
      setAgain(true);
      setDown(true);
    }
  };

  if (offline) return <NoConnection onRetry={onRetry} />;

  return (
    <ErrorPage
      title="Something broke on our end"
      line={again ? 'Still broken. It’s not you.' : 'The books fell over. It’s not you, give it a moment.'}
      shelf={<Shelf scene="500" phase={down ? 'down' : ''}><Digits n="500" /></Shelf>}
    >
      <button type="button" data-main onClick={() => void retry()} disabled={trying} className={MAIN}>
        {trying ? <><Spin /> Picking them up…</> : 'Try again'}
      </button>
      <HomeButton main={false} />
    </ErrorPage>
  );
}

// ------------------------------------------------------------------- no connection

/** The app cannot reach anything, and has nothing on screen to dim instead. */
export function NoConnection({ onRetry }: { onRetry?: () => Promise<unknown> }) {
  const [phase, setPhase] = useState<'' | 'busy' | 'still' | 'ok'>('');
  const retry = async () => {
    setPhase('busy');
    const [ok] = await Promise.all([reachable(), new Promise(r => setTimeout(r, 900))]);
    setPhase(ok ? 'ok' : 'still');
    if (ok) await onRetry?.().catch(() => {});
  };
  return (
    <ErrorPage
      title={phase === 'ok' ? 'There you are' : 'No connection'}
      line={phase === 'ok' ? 'Loading your shelves.' : phase === 'still' ? 'Still nothing. Check your Wi-Fi or cable.' : 'RateAnything needs the internet to load your shelves.'}
      shelf={<Shelf scene="offline" phase={phase === 'ok' ? 'ok' : ''}><Snow ok={phase === 'ok'} /></Shelf>}
    >
      <button type="button" data-main onClick={() => void retry()} disabled={phase === 'busy' || phase === 'ok'} className={MAIN}>
        {phase === 'busy' ? <><Spin /> Looking for a signal…</> : 'Try again'}
      </button>
    </ErrorPage>
  );
}

// ---------------------------------------------------------------------------- 429

export function TooMany({ seconds, onRetry }: { seconds: number; onRetry: () => void }) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft(l => l - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  const ready = left <= 0;

  return (
    <ErrorPage
      title={ready ? 'They’ve caught their breath' : 'Easy, you’re wearing them out'}
      line={ready ? 'Go ahead, try again.' : 'Too many requests at once. The books need a breather.'}
      shelf={<Shelf scene="429" phase={ready ? 'ok' : ''}><Digits n={String(Math.max(left, 0))} /></Shelf>}
    >
      {ready ? (
        <button type="button" data-main onClick={onRetry} className={MAIN}>Try again</button>
      ) : (
        <button type="button" disabled className={`${MAIN} tabular-nums`}>
          Try again in {left}s
        </button>
      )}
    </ErrorPage>
  );
}

// ---------------------------------------------------------------------------- 503

const WAKE_MS = 1600;

/** The desktop shell can't load an address with a # in it, so a plain reload would end on the webview's own error page. */
const restart = () => {
  history.replaceState(null, '', location.pathname);
  location.reload();
};

/** A page that stopped working while it was drawn. Starting over is the only retry that helps. */
export const Crashed = () => <ServerError onRetry={async () => { restart(); return true; }} />;

/**
 * `onCheck` asks whether the app is back; resolving true means it is. `message` is
 * the Dev Console's text, when maintenance was switched on there rather than the
 * server answering 503.
 */
export function Maintenance({ until, onCheck, message }: { until: Date | null; onCheck: () => Promise<boolean>; message?: string }) {
  const [awake, setAwake] = useState(false);
  const [stillDown, setStillDown] = useState(false);
  const at = until ? until.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const check = async () => {
    if (awake) return;
    setAwake(true);
    // the books get to wake up and hop before the answer, however fast it comes back
    const [up] = await Promise.all([onCheck().catch(() => false), new Promise(r => setTimeout(r, WAKE_MS))]);
    if (up) return restart();
    if (message != null) {
      setAwake(false);
      return setStillDown(true);
    }
    timer.current = setTimeout(() => setAwake(false), WAKE_MS);
  };

  // still down? look again every minute on its own
  useEffect(() => {
    const t = setInterval(() => void onCheck().then(up => up && restart()).catch(() => {}), 60_000);
    return () => clearInterval(t);
  }, [onCheck]);

  return (
    <ErrorPage
      title="We’re dusting the shelves"
      line={
        message != null ? message
        : awake
          ? at ? `Shh. You woke them. Back around ${at}.` : 'Shh. You woke them. Back soon.'
          : at ? `Down for maintenance until around ${at}. Please don’t wake the books.` : 'Down for maintenance. Please don’t wake the books.'
      }
      shelf={
        <Shelf scene="503" phase={awake ? 'wake' : ''}>
          <div className="es-sweep"><div><Mug face="eyes" /></div><em /><u /><u /></div>
        </Shelf>
      }
      fine={stillDown ? 'Still down. The app keeps checking by itself and lets you in when it’s back.' : undefined}
    >
      <button type="button" data-main onClick={() => void check()} disabled={awake} className={MAIN}>
        {awake ? <><Spin /> Checking…</> : 'Check again'}
      </button>
    </ErrorPage>
  );
}

// ------------------------------------------------------------------ suspended

/**
 * A suspended account, on launch or at sign-in. `info` comes from the app's own
 * check while its old session still works; a refused sign-in only knows that the
 * account is suspended, and the email we sent has the rest.
 */
export function Suspended({ info, contact, onLogout }: {
  info: { at: string; reason: string; note?: string | null; username: string } | null;
  contact: string;
  onLogout: () => void;
}) {
  const subject = encodeURIComponent(info ? `Appeal for @${info.username}` : 'Appeal');
  return (
    <ErrorPage
      title="Your account is suspended"
      line="You’ve been logged out everywhere. If you think we got it wrong, email us and we’ll look again."
      shelf={<Shelf scene="suspended"><div className="es-bnc"><Mug face="brow" /></div><Rope /></Shelf>}
      facts={
        <dl className="mt-5 grid max-w-150 grid-cols-[auto_auto] gap-x-5 gap-y-1.5 text-left text-[16px] [&_dd]:font-bold [&_dt]:text-ink/60">
          <dt>Reason</dt><dd>{info ? info.reason : 'In the email we sent you'}</dd>
          {info?.note && <><dt>Note</dt><dd>{info.note}</dd></>}
          {info && <><dt>Since</dt><dd>{new Date(info.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</dd></>}
          <dt>Your data</dt><dd>Kept. Nothing has been deleted.</dd>
        </dl>
      }
      fine={contact}
    >
      <a data-main href={`mailto:${contact}?subject=${subject}`} className={MAIN}>Appeal by email</a>
      <button type="button" onClick={onLogout} className={SIDE}>Log out</button>
    </ErrorPage>
  );
}

// ------------------------------------------------------------ update required

/**
 * Shown when `APP_VERSION < status.min_version`. Attempts an in-app Velopack
 * update via the Saucer bridge and falls back to the GitHub Releases page.
 */
export function UpdateRequired({ current, minVersion, releaseUrl }: {
  current: string;
  minVersion: string;
  releaseUrl: string;
}) {
  const [phase, setPhase] = useState<'idle' | 'updating' | 'up-to-date' | 'error'>('idle');
  const [detail, setDetail] = useState('');

  const updateNow = async () => {
    if (phase === 'updating') return;
    setPhase('updating');
    setDetail('');
    const res = await checkAndInstallUpdate(releaseUrl);
    if (res.kind === 'browser') {
      setPhase('idle');
    } else if (res.kind === 'up_to_date') {
      setPhase('up-to-date');
      setDetail('No newer release is published on GitHub yet. Try again in a moment.');
    } else if (res.kind === 'error') {
      setPhase('error');
      setDetail(res.message);
    }
    // When res.kind === 'restarting', Velopack is closing and relaunching the app.
  };

  return (
    <ErrorPage
      title="Time for an update"
      line={`You’re on ${current}, and RateAnything now needs ${minVersion} or newer. Your ratings, shelves and diary are safe.`}
      shelf={
        <Shelf scene="update">
          <div className="es-upd" data-busy={phase === 'updating'}><Mug face="eyes" /><b>{minVersion}</b></div>
        </Shelf>
      }
      fine={detail || `Takes about a minute.${getRemember() ? ' You won’t need to log in again.' : ''}`}
    >
      <button type="button" data-main onClick={() => void updateNow()} disabled={phase === 'updating'} className={MAIN}>
        {phase === 'updating' ? <><Spin /> Downloading…</> : `Download ${minVersion}`}
      </button>
      {detail && <a href={releaseUrl} target="_blank" rel="noreferrer" className={SIDE}>Get it from GitHub</a>}
    </ErrorPage>
  );
}
