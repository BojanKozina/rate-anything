/**
 * Settings, at /settings/:section(/:sub). Sections down the left; Blocked & muted
 * and the legal pages are sub-pages with a crumb back. One confirm dialog serves
 * every account action.
 */
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { HiddenRail } from '@/components/HiddenRail';
import { useDialog } from '@/components/overlay';
import { errText } from '@/features/library/api';
import { signOut } from '@/features/auth/signOut';
import { savePrefs } from '@/features/notifications/api';
import { ALL_ON } from '@/features/notifications/data';
import type { Prefs } from '@/features/notifications/data';
import { Toast } from '@/features/notifications/parts';
import { clearProfileCache, saveProfile } from '@/features/profile/api';
import type { Visibility } from '@/features/profile/api';
import { HiddenList } from '@/features/profile/safetyUi';
import { supabase } from '@/lib/supabaseClient';
import { CodeBoxes, EMPTY_CODE } from '@/components/CodeBoxes';
import pkg from '../../../package.json';
import { checkAndInstallUpdate, RELEASE_URL } from '@/lib/version';
import { refreshStatus } from '@/lib/appStatus';
import {
  changeEmail, changePassword, confirmEmailChange, deleteAccount, download, endSession, exportData, fetchDevices, savePrivacy, signOutOthers, strength, toCsv
} from './api';
import type { Device, Export, RequestRule } from './api';
import { DOCS } from './docs';
import type { DocKey } from './docs';
import { LegalDoc } from './LegalDoc';

const SECS = [
  ['account', 'Account', 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1.5-4 4.5-6 8-6s6.5 2 8 6'],
  ['privacy', 'Privacy & safety', 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'],
  ['notifications', 'Notifications', 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4'],
  ['data', 'Your data', 'M12 3v12M7 10l5 5 5-5M4 20h16'],
  ['about', 'About', 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v6M12 7.5h.01']
] as const;
type Sec = (typeof SECS)[number][0];

const VIS: [Visibility, string, string][] = [
  ['public', 'Public', 'Anyone can see your diary, reviews and shelves.'],
  ['friends', 'Friends', 'Only friends see your diary, reviews and shelves.'],
  ['private', 'Only me', 'Others only see your name and avatar.']
];
const REQ: [RequestRule, string][] = [['everyone', 'Everyone'], ['fof', 'Friends of friends'], ['nobody', 'No one']];
const NOTIFS: [keyof Omit<Prefs, 'paused'>, string, string][] = [
  ['requests', 'Friend requests', 'When someone wants to be friends, or accepts.'],
  ['ratings', 'Friends rating things', 'When a friend rates something highly, or picks a new Top 4.'],
  ['streak', 'Streak reminders', 'A nudge before your streak ends.']
];
const ABOUT: [DocKey, string, string][] = [
  ['credits', 'M12 3l2.6 5.6 6.1.6-4.6 4.1 1.3 6L12 16.3 6.6 19.3l1.3-6L3.3 9.2l6.1-.6z', 'TMDB, IGDB, Hardcover'],
  ['terms', 'M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7', ''],
  ['privacy', 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', ''],
  ['guide', 'M4 6h16M4 12h16M4 18h10', '']
];
const STR: [string, string][] = [['', 'rgba(255,255,255,.4)'], ['Weak', 'var(--color-coral-soft)'], ['Okay', 'var(--color-gold)'], ['Good', 'var(--color-games-tint)'], ['Strong', 'var(--color-mint)']];
const DEV_ICON = { desktop: 'M3 5h18v11H3zM8 20h8M12 16v4', phone: 'M8 3h8a1 1 0 011 1v16a1 1 0 01-1 1H8a1 1 0 01-1-1V4a1 1 0 011-1zM11 18h2' };

// the handoff's st-* pieces
const CARD = 'overflow-hidden rounded-panel border border-white/7 bg-panel';
const ROW = 'flex w-full items-center gap-3.5 border-t border-white/6 px-4.5 py-4 text-left first:border-t-0';
const RT = 'text-body font-bold';
const RD = 'text-meta text-ink-muted';
const BTN = 'inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.75 whitespace-nowrap rounded-control border border-white/18 px-3.5 text-meta font-bold transition-colors hover:border-white/32 hover:bg-white/6';
const MAIN = 'inline-flex h-9 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-control bg-coral px-3.5 text-meta font-bold text-ink-inverse hover:bg-coral-hover';
const OFF = 'cursor-default opacity-45 hover:bg-coral';
const IN = 'h-10.5 rounded-control border border-white/16 bg-sunk px-3 text-body font-normal text-ink outline-none focus:border-coral focus:shadow-ring';
const LBL = 'flex flex-col gap-1.5 text-meta font-bold text-ink-muted';
const H = 'm-0 mb-4 text-title font-extrabold';
const SUB = 'mt-1.5 px-1 text-meta font-bold text-ink-muted';
const IN_ANIM = 'animate-[stIn_.2s_ease-out_both] motion-reduce:animate-none';

const I = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
const Chevron = () => <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,.5)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>;
const Text = ({ t, d }: { t: string; d: React.ReactNode }) => (
  <div className="flex min-w-0 flex-1 flex-col gap-0.75"><span className={RT}>{t}</span><span className={RD}>{d}</span></div>
);

function Switch({ on, label, onFlip }: { on: boolean; label: string; onFlip: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onFlip}
            className={`relative h-6.5 w-11 shrink-0 cursor-pointer rounded-full transition-colors ${on ? 'bg-coral' : 'bg-white/14'}`}>
      <span className="absolute left-0.75 top-0.75 h-5 w-5 rounded-full bg-white shadow-card transition-transform duration-200 ease-out motion-reduce:transition-none"
            style={{ transform: on ? 'translateX(18px)' : 'none' }} />
    </button>
  );
}

function Seg<T extends string>({ label, value, options, onPick, role = 'radio' }: {
  label: string; value: T; options: [T, string][]; onPick: (v: T) => void; role?: 'radio' | 'tab';
}) {
  return (
    <div role={role === 'radio' ? 'radiogroup' : 'tablist'} aria-label={label} className="flex w-fit shrink-0 gap-0.5 rounded-control bg-white/6 p-0.75">
      {options.map(([v, l]) => (
        <button key={v} type="button" role={role} aria-checked={role === 'radio' ? value === v : undefined} aria-selected={role === 'tab' ? value === v : undefined}
                onClick={() => onPick(v)}
                className={`h-7.5 cursor-pointer rounded-control px-3 text-meta font-bold transition-colors ${value === v ? 'bg-white text-ground' : 'text-white/75 hover:text-ink'}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

const Crumb = ({ to, children }: { to: () => void; children: React.ReactNode }) => (
  <button type="button" onClick={to} className="mb-2.5 inline-flex w-fit cursor-pointer items-center gap-1.5 text-[13px] font-bold text-white/65 hover:text-white focus-visible:outline-2 focus-visible:outline-white">
    <I d="M15 6l-6 6 6 6" size={15} /> {children}
  </button>
);

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 5) return 'Active now';
  if (m < 60) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return d < 14 ? `${d} day${d === 1 ? '' : 's'} ago` : new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
};

type Modal =
  | { kind: 'email' } | { kind: 'password' } | { kind: 'device'; dev: Device } | { kind: 'others' } | { kind: 'logout' } | { kind: 'delete' };

export default function SettingsPage() {
  const navigate = useNavigate();
  const { section, sub } = useParams();
  const sec: Sec = SECS.some(s => s[0] === section) ? (section as Sec) : 'account';
  // sections replace each other in history, so Back leaves settings in one step
  const go = (s: Sec, rest?: string) => navigate(`/settings/${s}${rest ? `/${rest}` : ''}`, { replace: true });
  const opener = (useLocation().state as { from?: string } | null)?.from;

  const [me, setMe] = useState<{ id: string; username: string; email: string; visibility: Visibility; req: RequestRule; share: boolean; prefs: Prefs } | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [upd, setUpd] = useState<'idle' | 'checking' | 'latest' | 'error'>('idle');
  const [updMsg, setUpdMsg] = useState('');
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = (text: string, undo?: () => void) => {
    clearTimeout(timer.current);
    setToast({ text, undo: undo && (() => { setToast(null); undo(); }) });
    timer.current = setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    (async () => {
      const id = (await supabase.auth.getSession()).data.session?.user.id ?? '';
      const [settings, profile] = await Promise.all([
        supabase.rpc('my_settings').maybeSingle<{ email: string | null; friend_requests: RequestRule | null; share_activity: boolean | null; notification_prefs: Partial<Prefs> | null }>(),
        supabase.from('profiles').select('username, visibility').eq('id', id).single<{ username: string; visibility: Visibility }>()
      ]);
      if (settings.error) throw settings.error;
      if (profile.error) throw profile.error;
      const s = settings.data;
      setMe({ id, username: profile.data.username, visibility: profile.data.visibility, email: s?.email ?? '',
              req: s?.friend_requests ?? 'everyone', share: s?.share_activity ?? true, prefs: { ...ALL_ON, ...(s?.notification_prefs ?? {}) } });
    })().catch(e => setLoadErr(errText(e, 'Could not load your settings.')));
    fetchDevices().then(setDevices).catch(() => setDevices([]));
    return () => clearTimeout(timer.current);
  }, []);

  /** Optimistic: shows at once, goes back with a message if the save fails. */
  const patch = async (next: Partial<NonNullable<typeof me>>, write: () => Promise<unknown>) => {
    const before = me;
    setMe(m => (m ? { ...m, ...next } : m));
    try {
      await write();
      clearProfileCache();
    } catch (e) {
      setMe(before);
      say(errText(e, 'That did not save.'));
    }
  };

  // ---------------------------------------------------------------- account forms
  const [emailOpen, setEmailOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailPw, setEmailPw] = useState('');
  /** The new address a code went to, until it is confirmed. */
  const [pending, setPending] = useState('');
  /** Which address's code is asked for now: the new one first, then (secure change) the current one. */
  const [step, setStep] = useState<'new' | 'current'>('new');
  const [code, setCode] = useState<string[]>(EMPTY_CODE);
  const [codeErr, setCodeErr] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const confirmCode = async () => {
    if (!code.every(Boolean) || codeBusy || !me) return;
    setCodeBusy(true);
    setCodeErr('');
    try {
      const now = await confirmEmailChange(step === 'new' ? pending : me.email, code.join(''));
      setCode(EMPTY_CODE);
      if (now.toLowerCase() !== pending.toLowerCase()) return setStep('current'); // the other code is still owed
      setMe(m => (m ? { ...m, email: pending } : m));
      say(`Your email is now ${pending}`);
      setPending(''); setStep('new');
    } catch (e) {
      setCodeErr(errText(e, 'That code didn’t work. Check it, or send a new one.'));
    } finally {
      setCodeBusy(false);
    }
  };
  const [pwOpen, setPwOpen] = useState(false);
  const [pwCur, setPwCur] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwAgain, setPwAgain] = useState('');
  const [modal, setModal] = useState<Modal | null>(null);
  const [busy, setBusy] = useState(false);
  const [modalErr, setModalErr] = useState('');
  const [delName, setDelName] = useState('');
  const [delPw, setDelPw] = useState('');
  const [exp, setExp] = useState<'idle' | 'busy' | 'ready'>('idle');
  const exported = useRef<Export | null>(null);

  const emailOk = /^\S+@\S+\.\S+$/.test(newEmail) && newEmail !== me?.email && emailPw.length > 0;
  const str = strength(pwNew);
  const pwMismatch = pwAgain.length > 0 && pwAgain !== pwNew;
  const pwOk = pwCur.length > 0 && pwNew.length >= 8 && str >= 2 && pwAgain === pwNew;
  const others = (devices ?? []).filter(d => !d.current);

  const ask = (m: Modal) => {
    setModalErr('');
    setDelName('');
    setDelPw('');
    setModal(m);
  };

  const confirm = async () => {
    if (!modal || busy) return;
    setBusy(true);
    setModalErr('');
    try {
      switch (modal.kind) {
        case 'email':
          await changeEmail(newEmail, emailPw);
          setPending(newEmail); setStep('new'); setCode(EMPTY_CODE); setCodeErr('');
          setEmailOpen(false); setNewEmail(''); setEmailPw('');
          break;
        case 'password':
          await changePassword(pwCur, pwNew);
          say('Password changed. Other devices were signed out.');
          setPwOpen(false); setPwCur(''); setPwNew(''); setPwAgain('');
          setDevices(d => d?.filter(x => x.current) ?? d);
          break;
        case 'device':
          await endSession(modal.dev.id);
          setDevices(d => d?.filter(x => x.id !== modal.dev.id) ?? d);
          say(`Logged out of ${modal.dev.name}`);
          break;
        case 'others':
          await signOutOthers();
          setDevices(d => d?.filter(x => x.current) ?? d);
          say(`Logged out of ${others.length} other device${others.length === 1 ? '' : 's'}`);
          break;
        case 'logout':
          await signOut();
          return navigate('/', { replace: true });
        case 'delete':
          await deleteAccount(me!.id, delName, delPw);
          await signOut().catch(() => {}); // the session's user is already gone
          return navigate('/', { replace: true });
      }
      setModal(null);
    } catch (e) {
      setModalErr(errText(e, 'That did not work.'));
    } finally {
      setBusy(false);
    }
  };

  const startExport = async () => {
    setExp('busy');
    try {
      exported.current = await exportData();
      setExp('ready');
    } catch (e) {
      setExp('idle');
      say(errText(e, 'Could not pack your data.'));
    }
  };

  // ---------------------------------------------------------------- sections
  const account = (
    <>
      <h2 className={H}>Account</h2>
      <div className="flex flex-col gap-3.5">
        <div className={CARD}>
          <div className={ROW}>
            <Text t="Email" d={me?.email || '…'} />
            <button type="button" className={BTN} onClick={() => { setEmailOpen(o => !o); setNewEmail(''); setEmailPw(''); }}>{emailOpen ? 'Close' : 'Change'}</button>
          </div>
          {emailOpen && (
            <form className={`flex flex-col gap-3 px-4.5 pb-4.5 pt-1 ${IN_ANIM}`} onSubmit={e => { e.preventDefault(); if (emailOk) ask({ kind: 'email' }); }}>
              <label className={LBL}>New email<input className={IN} type="email" autoComplete="email" value={newEmail} onChange={e => setNewEmail(e.target.value.trim())} placeholder="you@example.com" /></label>
              <label className={LBL}>Current password<input className={IN} type="password" autoComplete="current-password" value={emailPw} onChange={e => setEmailPw(e.target.value)} placeholder="••••••••" /></label>
              <span className={RD}>We’ll send a code to the new address, and a heads-up to the old one.</span>
              <div className="flex justify-end gap-2">
                <button type="button" className={BTN} onClick={() => setEmailOpen(false)}>Cancel</button>
                <button type="submit" aria-disabled={!emailOk} className={`${MAIN} ${emailOk ? '' : OFF}`}>Send code</button>
              </div>
            </form>
          )}
          {pending && (
            <form className={`flex flex-col gap-3 px-4.5 pb-4.5 pt-1 ${IN_ANIM}`} onSubmit={e => { e.preventDefault(); void confirmCode(); }}>
              <div className={LBL}>
                <span key={step}>
                  {step === 'new' ? <>Enter the 6-digit code we sent to <b className="text-white">{pending}</b></>
                    : <>One more: enter the code we sent to your current address, <b className="text-white">{me?.email}</b></>}
                </span>
                <CodeBoxes code={code} setCode={setCode} focusWhen={!!pending && step !== null} className="h-13 rounded-control bg-sunk text-title" />
              </div>
              {codeErr && <p role="alert" className="m-0 text-meta font-bold text-coral-soft">{codeErr}</p>}
              <span className={RD}>Your email doesn’t change until you enter it. The code expires in an hour.</span>
              <div className="flex justify-end gap-2">
                <button type="button" className={BTN} onClick={() => { setPending(''); setStep('new'); setCode(EMPTY_CODE); }}>Cancel</button>
                <button type="submit" aria-disabled={!code.every(Boolean) || codeBusy} className={`${MAIN} ${code.every(Boolean) && !codeBusy ? '' : OFF}`}>
                  {codeBusy ? 'Checking…' : 'Confirm'}
                </button>
              </div>
            </form>
          )}
          <div className={ROW}>
            <Text t="Password" d="Changing it signs you out everywhere else." />
            <button type="button" className={BTN} onClick={() => { setPwOpen(o => !o); setPwCur(''); setPwNew(''); setPwAgain(''); }}>{pwOpen ? 'Close' : 'Change'}</button>
          </div>
          {pwOpen && (
            <form className={`flex flex-col gap-3 px-4.5 pb-4.5 pt-1 ${IN_ANIM}`} onSubmit={e => { e.preventDefault(); if (pwOk) ask({ kind: 'password' }); }}>
              <label className={LBL}>Current password<input className={IN} type="password" autoComplete="current-password" value={pwCur} onChange={e => setPwCur(e.target.value)} /></label>
              <label className={LBL}>New password<input className={IN} type="password" autoComplete="new-password" value={pwNew} onChange={e => setPwNew(e.target.value)} /></label>
              <div className="flex items-center gap-2.5">
                <div className="flex flex-1 gap-1" aria-hidden>
                  {[1, 2, 3, 4].map(i => <span key={i} className="h-1 flex-1 rounded-sm transition-colors" style={{ background: i <= str ? STR[str][1] : 'rgba(255,255,255,.1)' }} />)}
                </div>
                <span aria-live="polite" className={`${RD} min-w-17.5 text-right`} style={{ color: STR[str][1] }}>{pwNew && pwNew.length < 8 ? 'Too short' : STR[str][0]}</span>
              </div>
              <label className={LBL}>Confirm new password
                <input className={`${IN} ${pwMismatch ? 'border-coral-soft' : ''}`} type="password" autoComplete="new-password" aria-invalid={pwMismatch}
                       aria-describedby={pwMismatch ? 'pw-mismatch' : undefined} value={pwAgain} onChange={e => setPwAgain(e.target.value)} />
              </label>
              {pwMismatch && <p id="pw-mismatch" role="alert" className="m-0 text-meta font-bold text-coral-soft">The passwords don’t match.</p>}
              <span className={RD}>At least 8 characters. Changing it signs you out everywhere else.</span>
              <div className="flex justify-end gap-2">
                <button type="button" className={BTN} onClick={() => setPwOpen(false)}>Cancel</button>
                <button type="submit" aria-disabled={!pwOk} className={`${MAIN} ${pwOk ? '' : OFF}`}>Change password</button>
              </div>
            </form>
          )}
          <div className={ROW}>
            <Text t="Log out" d="Sign out of RateAnything on this device." />
            <button type="button" className={BTN} onClick={() => ask({ kind: 'logout' })}><I d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" size={15} /> Log out</button>
          </div>
        </div>
        <div className={SUB}>Where you’re signed in</div>
        <div className={CARD}>
          {devices === null && <div className={ROW}><span className={RD}>Loading…</span></div>}
          {devices?.map(d => (
            <div key={d.id} className={ROW}>
              <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-card bg-white/6 text-white/80"><I d={DEV_ICON[d.kind]} size={20} /></span>
              <Text t={d.name} d={<span className={d.current ? 'text-mint' : undefined}>{d.current ? 'Active now' : ago(d.lastUsed)}</span>} />
              {d.current
                ? <span className={`${RD} font-bold text-mint`}>This device</span>
                : <button type="button" className={BTN} onClick={() => ask({ kind: 'device', dev: d })}>Log out</button>}
            </div>
          ))}
          {others.length > 0 && (
            <div className={`${ROW} justify-end`}>
              <button type="button" className={`${BTN} border-coral/45 text-coral-soft hover:border-coral/70 hover:bg-coral/8`} onClick={() => ask({ kind: 'others' })}>
                Log out all other devices
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );

  const privacy = me && (
    <>
      <h2 className={H}>Privacy &amp; safety</h2>
      <div className="flex flex-col gap-3.5">
        <div className={CARD}>
          <div className={`${ROW} items-start`}>
            <Text t="Who can see your profile" d={VIS.find(v => v[0] === me.visibility)![2]} />
            <Seg label="Who can see your profile" value={me.visibility} options={VIS.map(([k, l]) => [k, l])}
                 onPick={v => void patch({ visibility: v }, () => saveProfile(me.id, { visibility: v }))} />
          </div>
          {me.visibility === 'private' && (
            <div role="note" className={`mx-4.5 mb-4 flex items-start gap-2.5 rounded-card border border-gold/25 bg-gold/8 px-3.5 py-3 text-meta text-white/80 ${IN_ANIM}`}>
              <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--color-gold)" strokeWidth="2" strokeLinecap="round" className="mt-px shrink-0"><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.5h.01" /></svg>
              <span>Your friends won’t be able to see you anymore. Your diary, reviews and shelves disappear for everyone, and you won’t show up in their feeds.</span>
            </div>
          )}
          <div className={`${ROW} items-start`}>
            <Text t="Who can send you friend requests" d="Requests from anyone else are blocked quietly." />
            <Seg label="Who can send you friend requests" value={me.req} options={REQ}
                 onPick={v => void patch({ req: v }, () => savePrivacy(me.id, { friend_requests: v }))} />
          </div>
          <div className={ROW}>
            <Text t="Show my activity to friends" d="Your ratings and Top 4 picks appear in friends’ notifications." />
            <Switch on={me.share} label="Show my activity to friends" onFlip={() => void patch({ share: !me.share }, () => savePrivacy(me.id, { share_activity: !me.share }))} />
          </div>
        </div>
        <div className={CARD}>
          <button type="button" className={`${ROW} cursor-pointer transition-colors hover:bg-white/3.5`} onClick={() => go('privacy', 'blocked')}>
            <Text t="Blocked & muted" d="People you’ve hidden, and how to undo it." />
            <Chevron />
          </button>
        </div>
      </div>
    </>
  );

  const blocked = (
    <>
      <Crumb to={() => go('privacy')}>Privacy &amp; safety</Crumb>
      <h2 className={H}>Blocked &amp; muted</h2>
      <div className={`${CARD} px-4.5 py-4`}>
        <HiddenList say={(text, undo) => say(text, undo)} />
      </div>
      <p className={`${RD} mt-3.5 px-0.5`}>To mute or block someone, use the ⋯ on their profile or on anything they post.</p>
    </>
  );

  const setPrefs = (p: Prefs) => me && void patch({ prefs: p }, () => savePrefs(me.id, p));
  const notifications = me && (
    <>
      <h2 className={H}>Notifications</h2>
      <div className="flex flex-col gap-3.5">
        <div className={CARD}>
          {NOTIFS.map(([k, t, d]) => (
            <div key={k} className={ROW}>
              <Text t={t} d={d} />
              <Switch on={me.prefs[k] && !me.prefs.paused} label={`${t} in app`} onFlip={() => setPrefs({ ...me.prefs, [k]: !me.prefs[k] })} />
            </div>
          ))}
        </div>
        <div className={CARD}>
          <div className={ROW}>
            <Text t="Pause all notifications" d="Nothing in the app until you turn this off." />
            <Switch on={me.prefs.paused} label="Pause all notifications" onFlip={() => setPrefs({ ...me.prefs, paused: !me.prefs.paused })} />
          </div>
        </div>
      </div>
    </>
  );

  const data = (
    <>
      <h2 className={H}>Your data</h2>
      <div className="flex flex-col gap-3.5">
        <div className={CARD}>
          <div className={ROW}>
            <Text t="Download your data" d={
              exp === 'ready' ? 'Ready. Everything as JSON, and your library as CSV.'
              : exp === 'busy' ? 'We’re packing it up.'
              : 'A copy of your ratings, reviews, shelves, diary and friends.'} />
            {exp === 'idle' && <button type="button" className={BTN} onClick={() => void startExport()}>Request download</button>}
            {exp === 'busy' && (
              <span className={`${RD} flex items-center gap-2`}>
                <span aria-hidden className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/70 border-r-transparent motion-reduce:animate-none" /> Preparing…
              </span>
            )}
            {exp === 'ready' && exported.current && (
              <span className="flex gap-2">
                <button type="button" className={MAIN} onClick={() => download(`rateanything-${me?.username}.json`, JSON.stringify(exported.current, null, 2), 'application/json')}>Download .json</button>
                <button type="button" className={BTN} onClick={() => download(`rateanything-${me?.username}-library.csv`, toCsv(exported.current!.library), 'text/csv')}>.csv</button>
              </span>
            )}
          </div>
        </div>
        <div className={CARD}>
          <div className={ROW}>
            <Text t="Delete your account" d="Deletes everything straight away: ratings, reviews, shelves, diary and friends. This can’t be undone." />
            <button type="button" className={`${BTN} text-coral-soft`} onClick={() => ask({ kind: 'delete' })}>Delete account…</button>
          </div>
        </div>
      </div>
    </>
  );

  const doc = sub && sub in DOCS ? (sub as DocKey) : null;
  const about = doc ? (
    <div className={IN_ANIM} key={doc}>
      <Crumb to={() => go('about')}>About</Crumb>
      <LegalDoc which={doc} onLink={to => (to === 'data' ? go('data') : go('about', to))} />
    </div>
  ) : (
    <>
      <h2 className={H}>About</h2>
      <div className="flex flex-col gap-3.5">
        <div className={CARD}>
          {ABOUT.map(([k, icon, meta]) => (
            <button key={k} type="button" onClick={() => go('about', k)}
                    className={`${ROW} cursor-pointer transition-colors hover:bg-white/3.5`}>
              <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-card bg-white/6 text-white/80"><I d={icon} /></span>
              <span className={`${RT} flex-1`}>{DOCS[k].title}</span>
              <span className={RD}>{meta || DOCS[k].meta.replace('Last updated', 'Updated')}</span>
              <Chevron />
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3 px-1 pt-1">
          <div className="flex flex-col gap-0.5">
            <span className={RD}>RateAnything {pkg.version}</span>
            {updMsg && (
              <span className={`text-micro ${upd === 'error' ? 'text-coral-soft' : 'text-white/55'}`}>{updMsg}</span>
            )}
          </div>
          <button
            type="button"
            disabled={upd === 'checking'}
            onClick={async () => {
              setUpd('checking');
              setUpdMsg('');
              void refreshStatus();
              const res = await checkAndInstallUpdate(RELEASE_URL);
              if (res.kind === 'browser') {
                setUpd('idle');
              } else if (res.kind === 'up_to_date') {
                setUpd('latest');
                setUpdMsg('You’re on the latest version.');
              } else if (res.kind === 'error') {
                setUpd('error');
                setUpdMsg(res.message);
              }
            }}
            className="cursor-pointer rounded-control border border-white/14 bg-white/4 px-3 py-1.5 text-micro font-bold text-white/85 transition-colors hover:bg-white/10 disabled:opacity-50"
          >
            {upd === 'checking' ? 'Checking…' : 'Check for updates'}
          </button>
        </div>
      </div>
    </>
  );

  const body = loadErr ? <p className="text-body text-coral-soft">{loadErr}</p>
    : sec === 'account' ? account
    : !me ? <p className={RD}>Loading…</p>
    : sec === 'privacy' ? (sub === 'blocked' ? blocked : privacy)
    : sec === 'notifications' ? notifications
    : sec === 'data' ? data
    : about;

  return (
    <>
      <HiddenRail label="Back to profile" onBack={() => (opener === 'profile' ? navigate(-1) : navigate('/profile'))} />
      <div className="grid h-full grid-cols-[240px_minmax(0,1fr)] overflow-y-auto bg-ground text-white scrollbar-thin">
        <nav aria-label="Settings sections" className="sticky top-0 flex h-full flex-col gap-0.5 self-start border-r border-white/7 py-10 pl-8.5 pr-4">
          <span className="px-3 pb-4.5 text-title font-extrabold">Settings</span>
          {SECS.map(([k, l, icon]) => (
            <button key={k} type="button" aria-current={sec === k ? 'page' : undefined} onClick={() => go(k)}
                    className={`flex h-10.5 cursor-pointer items-center gap-3 rounded-card px-3 text-left text-meta font-bold transition-colors ${
                      sec === k ? 'bg-white/8 text-ink shadow-[inset_3px_0_0_var(--color-coral)]' : 'text-white/65 hover:bg-white/4 hover:text-ink'}`}>
              <I d={icon} /> {l}
            </button>
          ))}
        </nav>
        <main className="px-14 pb-30 pt-10">
          <div key={`${sec}/${sub ?? ''}`} className={`max-w-170 ${IN_ANIM}`}>{body}</div>
        </main>
      </div>

      {modal && me && (
        <Confirm
          modal={modal}
          email={me.email}
          newEmail={newEmail}
          others={others.length}
          username={me.username}
          delName={delName} setDelName={setDelName} delPw={delPw} setDelPw={setDelPw}
          busy={busy}
          error={modalErr}
          onClose={() => !busy && setModal(null)}
          onConfirm={() => void confirm()}
        />
      )}
      {toast && <Toast text={toast.text} onUndo={toast.undo} onClose={() => setToast(null)} />}
    </>
  );
}

function Confirm({ modal, email, newEmail, others, username, delName, setDelName, delPw, setDelPw, busy, error, onClose, onConfirm }: {
  modal: Modal; email: string; newEmail: string; others: number; username: string;
  delName: string; setDelName: (v: string) => void; delPw: string; setDelPw: (v: string) => void;
  busy: boolean; error: string; onClose: () => void; onConfirm: () => void;
}) {
  const panel = useDialog(true, onClose);
  const c = {
    email: { t: `Change your email to ${newEmail}?`, a: 'Send code', l: [`We’ll send a 6-digit code to ${newEmail}.`, 'Nothing changes until you enter it.', `${email} gets a heads-up, in case this wasn’t you.`] },
    password: { t: 'Change your password?', a: 'Change password', l: ['You’ll stay signed in here.', `Every other device gets signed out${others ? ` (${others} right now).` : '.'}`] },
    device: { t: `Log out of ${modal.kind === 'device' ? modal.dev.name : ''}?`, a: 'Log out', l: ['Whoever is using it will have to sign in again within the hour.', 'Nothing on your account is lost.'] },
    others: { t: 'Log out everywhere else?', a: `Log out ${others} ${others === 1 ? 'device' : 'devices'}`, l: ['Every device except this one gets signed out.', 'If you don’t recognise one of them, change your password too.'] },
    logout: { t: 'Log out of RateAnything?', a: 'Log out', no: 'Cancel', l: ['You can sign back in at any time. Nothing on your account is lost.'] },
    delete: { t: 'Delete your account?', a: 'Delete forever', l: ['Your account is deleted the moment you press the button.', 'Your ratings, reviews, shelves, diary and friends are gone for good.', 'There’s no way to get any of it back. Download your data first if you want a copy.'] }
  }[modal.kind] as { t: string; a: string; no?: string; l: string[] };
  const blocked = busy || (modal.kind === 'delete' && (delName.trim().toLowerCase() !== username || !delPw));

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-4">
      <div aria-hidden className="absolute inset-0 animate-[stFade_.15s_ease-out_both] bg-scrim/70 motion-reduce:animate-none" onClick={onClose} />
      <div ref={panel} role="alertdialog" aria-modal="true" aria-labelledby="st-mt"
           className="relative flex w-full flex-col gap-3.5 rounded-panel border border-white/12 bg-raised p-6 text-ink shadow-lifted animate-[stIn_.18s_ease-out_both] motion-reduce:animate-none"
           style={{ maxWidth: c.l.length ? 460 : 420 }}>
        <h3 id="st-mt" className="m-0 text-title font-extrabold">{c.t}</h3>
        {c.l.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-meta leading-[1.45] text-white/75">
            {c.l.map(t => <li key={t} className="flex gap-2.5"><span aria-hidden className="mt-2 h-1.25 w-1.25 shrink-0 rounded-[1px] bg-white/40" />{t}</li>)}
          </ul>
        )}
        {modal.kind === 'delete' && (
          <>
            <label className={LBL}><span>Type <b className="text-ink">{username}</b> to confirm</span>
              <input className={IN} type="text" autoComplete="off" spellCheck={false} value={delName} onChange={e => setDelName(e.target.value)} />
            </label>
            <label className={LBL}>Password<input className={IN} type="password" autoComplete="current-password" value={delPw} onChange={e => setDelPw(e.target.value)} /></label>
          </>
        )}
        {error && <p role="alert" className="m-0 text-meta font-bold text-coral-soft">{error}</p>}
        <div className="mt-1 flex justify-end gap-2">
          <button type="button" className={BTN} onClick={onClose}>{c.no ?? 'Cancel'}</button>
          <button type="button" aria-disabled={blocked} className={`${MAIN} ${blocked ? OFF : ''}`} onClick={() => !blocked && onConfirm()}>
            {busy ? 'Working…' : c.a}
          </button>
        </div>
      </div>
    </div>
  );
}
