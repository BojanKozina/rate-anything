/**
 * The full-page errors: 404, 403, 500, 429 and 503. Each is the same column (shelf,
 * words, actions) over the app ground, with the dock still there except on 503,
 * where the app itself is down.
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import AppDock from '@/app/layout/AppDock';
import { Lock } from '@/components/icons';
import { Bouncer, Rope, Shelf, near } from './shelf';

const HOME_PATH = 'M4 11l8-7 8 7v9h-5v-6H9v6H4z';
const BTN = 'inline-flex cursor-pointer items-center justify-center gap-2.5 whitespace-nowrap font-bold focus-visible:outline-white';
export const MAIN = `${BTN} h-15 min-w-60 rounded-[14px] bg-coral px-9 text-[18px] font-extrabold text-ink-inverse hover:bg-coral-hover disabled:cursor-default disabled:opacity-75 disabled:hover:bg-coral`;
export const GHOST_BTN = `${BTN} h-11 rounded-[10px] border border-white/18 px-5 text-[14px] hover:border-white/32 hover:bg-white/6 disabled:cursor-default disabled:text-white/50`;

export const Spin = () => <span aria-hidden className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent" />;

function ErrorPage({ shelf, title, line, children, dock = true, className = '' }: {
  shelf: ReactNode;
  title: string;
  line: string;
  children: ReactNode;
  dock?: boolean;
  className?: string;
}) {
  const navigate = useNavigate();
  const root = useRef<HTMLDivElement>(null);
  // the main action takes focus, so Enter does the obvious thing
  useEffect(() => root.current?.querySelector<HTMLButtonElement>('[data-main]')?.focus(), []);
  return (
    <div ref={root} className={`relative flex min-h-full w-full flex-col items-center justify-center gap-8.5 bg-ground px-6 pb-28 pt-9 text-white ${className}`}>
      {shelf}
      <div className="flex max-w-160 flex-col items-center gap-2.5 text-center">
        <h1 className="m-0 text-[34px] font-extrabold leading-tight tracking-[-0.02em]">{title}</h1>
        <p aria-live="polite" className="m-0 text-body text-white/65">{line}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2.5">{children}</div>
      {dock && (
        <div className="pointer-events-none fixed inset-0 z-40 [&>*]:pointer-events-auto">
          <AppDock onHome={() => navigate('/home')} onProfile={() => navigate('/profile')} />
        </div>
      )}
    </div>
  );
}

function HomeButton({ main = true }: { main?: boolean }) {
  const navigate = useNavigate();
  return (
    <button type="button" data-main={main || undefined} onClick={() => navigate('/home', { replace: true })} className={main ? MAIN : GHOST_BTN}>
      {main && (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={HOME_PATH} />
        </svg>
      )}
      Back home
    </button>
  );
}

// ---------------------------------------------------------------------------- 404

export function NotFound() {
  return (
    <ErrorPage
      title="This one’s not on the shelf"
      line="The page may have moved, or the link is broken."
      shelf={
        <Shelf
          spacing={13}
          gap={<span className="es-gap text-[30px] font-extrabold tracking-[-0.02em]">404</span>}
          pose={(b, eyed) => ({
            face: eyed ? 'blind' : null,
            // the book by the gap feels around for the missing one
            style: b.key === 'L3' ? { transformOrigin: 'bottom right', animation: 'esSway 3.4s ease-in-out infinite alternate' } : undefined
          })}
        />
      }
    >
      <HomeButton />
    </ErrorPage>
  );
}

// ---------------------------------------------------------------------------- 403

export function Forbidden({ who, pending = false, onAdd }: {
  /** Set for a private profile; left out for any other "no access". */
  who?: { username: string; colour: string | null };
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
    timer.current = setTimeout(() => setAside(false), 1500);
    try {
      await onAdd?.();
    } catch {
      setSent(false);
      setErr('That request didn’t go through. Try again.');
    }
  };

  const shelf = (gap: ReactNode) => (
    <Shelf
      gap={<span className="es-gap">{gap}<Rope open={!!who && aside} /></span>}
      after={<Bouncer aside={!!who && aside} />}
      pose={(_, eyed) => ({ face: eyed ? 'open' : null })}
    />
  );

  if (!who) {
    return (
      <ErrorPage className="es-deny" title="You can’t open this" line="It belongs to someone else, or you’re signed out." shelf={shelf(
        <span className="absolute left-1/2 top-6.5 -translate-x-1/2"><Lock size={34} /></span>
      )}>
        <HomeButton />
      </ErrorPage>
    );
  }

  const tint = who.colour ?? 'var(--color-books)';
  return (
    <ErrorPage
      title={`${who.username}’s shelf is private`}
      line={err || (sent ? `Request sent. The bouncer steps aside once ${who.username} says yes.` : 'The bouncer only lets friends through.')}
      shelf={shelf(
        <span
          className="absolute left-1/2 top-4.5 flex h-13 w-13 -translate-x-1/2 items-center justify-center rounded-xl text-[22px] font-extrabold"
          style={{ background: `color-mix(in oklab, ${tint} 35%, #0b0909)`, color: `color-mix(in oklab, ${tint} 55%, white)` }}
        >
          {who.username[0]?.toUpperCase()}
        </span>
      )}
    >
      <button type="button" data-main onClick={() => void add()} disabled={sent} className={MAIN}>
        {sent ? 'Request sent' : 'Add friend'}
      </button>
      <HomeButton main={false} />
    </ErrorPage>
  );
}

// ---------------------------------------------------------------------------- 500

const FALL: Record<string, number> = { L3: -17, L2: -12, L1: -8, L0: -5, R0: 17, R1: 12, R2: 8 };

/** `onRetry` re-asks for the page; resolving false means it failed again. */
/** How long the books stand after Try again: the stand-up (.7s + stagger) and a beat upright. */
const STAND_MS = 1200;

export function ServerError({ onRetry }: { onRetry: () => Promise<boolean> }) {
  const [down, setDown] = useState(false);
  const [trying, setTrying] = useState(false);
  // one frame standing, so the fall has somewhere to start from
  useEffect(() => {
    const t = setTimeout(() => setDown(true), 120);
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
      setDown(true);
    }
  };

  return (
    <ErrorPage
      title="Something broke on our end"
      line="The books fell over. It’s not you, give it a moment."
      shelf={
        <Shelf
          spacing={20}
          gap={<span className="es-gap text-[30px] font-extrabold tracking-[-0.02em]">500</span>}
          pose={(b, eyed) => {
            const n = near(b);
            return {
              face: eyed ? (down ? 'x' : 'open') : null,
              style: {
                transformOrigin: b.side === 'L' ? 'bottom left' : 'bottom right',
                transform: down ? `rotate(${FALL[b.key]}deg)` : 'none',
                transition: down ? `transform .85s cubic-bezier(.55,0,.4,1.16) ${n * 0.16}s` : `transform .7s cubic-bezier(.3,1.35,.5,1) ${(3 - n) * 0.07}s`
              }
            };
          }}
        />
      }
    >
      <button type="button" data-main onClick={() => void retry()} disabled={trying} className={MAIN}>
        {trying ? <><Spin /> Picking them up…</> : 'Try again'}
      </button>
      <HomeButton main={false} />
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
      shelf={
        <Shelf
          gap={
            <span className="es-gap text-[34px] font-extrabold tabular-nums" style={{ color: ready ? 'var(--color-mint)' : '#FF9A9A' }}>
              {Math.max(left, 0)}
            </span>
          }
          pose={(b, eyed) => {
            const n = b.side === 'L' ? b.i : 4 + b.i;
            return {
              face: eyed ? (ready ? 'open' : 'half') : null,
              sweat: !ready && (b.key === 'L1' || b.key === 'R1'),
              style: {
                transformOrigin: 'bottom center',
                animation: ready ? `esBoing .6s ease-out ${n * 0.05}s 1` : `esPant .42s ease-in-out ${n * 0.07}s infinite alternate`
              }
            };
          }}
        />
      }
    >
      {ready ? (
        <button type="button" data-main onClick={onRetry} className={MAIN}>Try again</button>
      ) : (
        <button type="button" disabled className={`${MAIN} border border-coral/35 bg-coral/8! tabular-nums text-[#FF9A9A]! opacity-100!`}>
          Try again in {left}s
        </button>
      )}
    </ErrorPage>
  );
}

// ---------------------------------------------------------------------------- 503

const WAKE_MS = 1600;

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
    if (up) return location.reload();
    if (message != null) {
      setAwake(false);
      return setStillDown(true);
    }
    timer.current = setTimeout(() => setAwake(false), WAKE_MS);
  };

  // still down? look again every minute on its own
  useEffect(() => {
    const t = setInterval(() => void onCheck().then(up => up && location.reload()).catch(() => {}), 60_000);
    return () => clearInterval(t);
  }, [onCheck]);

  return (
    <ErrorPage
      dock={false}
      title="We’re dusting the shelves"
      line={
        message != null ? message
        : awake
          ? at ? `Shh. You woke them. Back around ${at}.` : 'Shh. You woke them. Back soon.'
          : at ? `Down for maintenance until around ${at}. Please don’t wake the books.` : 'Down for maintenance. Please don’t wake the books.'
      }
      shelf={
        <Shelf
          gap={
            <span className="es-gap">
              <span className="es-sweeper" style={{ animationPlayState: awake ? 'paused' : 'running' }}>
                {/* the hop runs on this inner box, so the sweep keeps its place */}
                <span className="absolute inset-0" style={{ animation: awake ? 'esHop .7s cubic-bezier(.3,0,.3,1) 1' : 'none' }}>
                  <span className="es-sweepbook"><EyesOpen /></span>
                  <span className="es-broom" />
                  <span className="es-dust" />
                  <span className="es-dust es-dust2" />
                </span>
              </span>
            </span>
          }
          pose={(b, eyed) => ({
            face: eyed ? (awake ? 'open' : 'shut') : null,
            zzz: eyed && !awake && b.key !== 'R0',
            zDelay: ((b.key.charCodeAt(1) * 7) % 20) / 10,
            style: { animation: awake ? `esWake .6s ease-out ${(b.side === 'L' ? b.i : 4 + b.i) * 0.05}s 1` : 'none' }
          })}
        />
      }
    >
      <button type="button" data-main onClick={() => void check()} disabled={awake} className={MAIN}>
        {awake ? <><Spin /> Checking…</> : 'Check again'}
      </button>
      {message != null && (
        <span aria-live="polite" className="w-full text-center text-[14px] text-white/50">
          {stillDown ? 'Still down. The app keeps checking by itself and lets you in when it’s back.' : ''}
        </span>
      )}
    </ErrorPage>
  );
}

const EyesOpen = () => (
  <span className="es-eyes" style={{ top: 10 }}>
    <span className="es-eye" style={{ height: 6, width: 6 }}><span className="es-pupil" /></span>
    <span className="es-eye" style={{ height: 6, width: 6 }}><span className="es-pupil" /></span>
  </span>
);

// ------------------------------------------------------------------ suspended

const SUS_COLORS = ['#5B9BFF', '#FF8A3D', '#B57BFF', '#7BDCA0', '#F5C451', '#FF7171'];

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
  const [c1, c2] = useState(() => {
    const k = Math.floor(Math.random() * SUS_COLORS.length);
    return [SUS_COLORS[k], SUS_COLORS[(k + 2) % SUS_COLORS.length]];
  })[0];
  const when = info && new Date(info.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const subject = encodeURIComponent(info ? `Appeal for @${info.username}` : 'Appeal');
  return (
    <ErrorPage
      dock={false}
      className="animate-[stIn_.4s_ease-out_both] motion-reduce:animate-none"
      title="Your account is suspended"
      line={info
        ? `We suspended @${info.username} on ${when}. You’ve been signed out on all your devices.`
        : 'You’ve been signed out on all your devices. We emailed you the reason and how to appeal.'}
      shelf={
        <div aria-hidden className="relative flex items-end gap-1.25 px-4.5 after:absolute after:inset-x-0 after:-bottom-2.5 after:h-2.5 after:rounded-sm after:bg-[#2A2023]">
          <span className="h-35 w-7 rounded shadow-[inset_-3px_0_0_rgba(0,0,0,.25)]" style={{ background: c1 }} />
          <span className="relative h-44 w-14.5 rounded bg-[#171314] shadow-[inset_-3px_0_0_rgba(0,0,0,.25)]">
            <span className="absolute left-1/2 top-2.25 flex -translate-x-1/2 gap-1.5">
              <i className="h-0.75 w-2.75 rotate-[14deg] rounded-sm bg-white" /><i className="h-0.75 w-2.75 -rotate-[14deg] rounded-sm bg-white" />
            </span>
            <span className="absolute left-1/2 top-4.5 flex -translate-x-1/2 gap-1">
              {[0, 1].map(k => (
                <i key={k} className="relative h-2.25 w-2 rounded-full bg-[#F4EDE8] after:absolute after:left-0.5 after:top-0.75 after:h-1 after:w-1 after:rounded-full after:bg-[#0B0909]" />
              ))}
            </span>
          </span>
          <span className="h-37.5 w-6.5 rounded shadow-[inset_-3px_0_0_rgba(0,0,0,.25)]" style={{ background: c2 }} />
        </div>
      }
    >
      <dl className="m-0 grid w-full max-w-90 grid-cols-[auto_1fr] gap-x-5.5 gap-y-2 text-left text-[15px]">
        <dt className="text-white/50">Reason</dt>
        <dd className="m-0 font-bold">{info ? info.reason : 'In the email we sent you'}</dd>
        {info?.note && <><dt className="text-white/50">Note</dt><dd className="m-0">{info.note}</dd></>}
        <dt className="text-white/50">Your data</dt>
        <dd className="m-0 font-bold">Kept. Nothing has been deleted.</dd>
      </dl>
      <div className="flex w-full justify-center gap-3">
        <a data-main href={`mailto:${contact}?subject=${subject}`} className={`${MAIN} min-w-0 no-underline`}>Appeal by email</a>
        <button type="button" onClick={onLogout} className={`${GHOST_BTN} h-15 rounded-[14px] px-7 text-[16px]`}>Log out</button>
      </div>
      <span className="w-full text-center text-[14px] text-white/50">Think we got it wrong? Email {contact} and we’ll take another look.</span>
    </ErrorPage>
  );
}

// ------------------------------------------------------------ update required

type SaucerBridge = {
  call?: <T = unknown>(name: string, params?: unknown[]) => Promise<T>;
};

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
    const saucer = (window as Window & { saucer?: SaucerBridge }).saucer;
    if (!saucer?.call) {
      window.open(releaseUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    setPhase('updating');
    setDetail('');
    try {
      const res = await saucer.call<string>('check_and_install_update', []);
      if (res === 'up_to_date') {
        setPhase('up-to-date');
        setDetail('No newer release is published on GitHub yet. Try again in a moment.');
      } else if (res?.startsWith('error:')) {
        setPhase('error');
        setDetail(res.slice(6) || 'Could not install the update automatically.');
      }
      // When res === 'restarting', Velopack is closing and relaunching the app.
    } catch (err) {
      setPhase('error');
      setDetail(err instanceof Error ? err.message : 'Could not install the update automatically.');
    }
  };

  return (
    <ErrorPage
      dock={false}
      title="Update required"
      line={`RateAnything ${minVersion} or newer is required to continue (you’re on ${current}).`}
      shelf={<Shelf gap={null} pose={(_b, eyed) => ({ face: eyed ? 'open' : null })} />}
    >
      <div className="flex w-full flex-wrap justify-center gap-3">
        <button type="button" data-main onClick={() => void updateNow()} disabled={phase === 'updating'} className={MAIN}>
          {phase === 'updating' ? <><Spin /> Updating…</> : 'Update now'}
        </button>
        <a href={releaseUrl} target="_blank" rel="noreferrer" className={`${GHOST_BTN} inline-flex h-15 items-center rounded-[14px] px-7 text-[16px] no-underline`}>
          Download from GitHub
        </a>
      </div>
      {detail && (
        <span aria-live="polite" className="w-full text-center text-[14px] text-white/55">
          {detail}
        </span>
      )}
    </ErrorPage>
  );
}
