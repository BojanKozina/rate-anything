/**
 * Settings, at /settings/:section(/:sub). Sections down the left; the legal
 * pages are sub-pages of About with a way back. One confirm dialog serves
 * every account action.
 */
import { LINK } from '@/components/controls';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { HiddenRail } from '@/components/HiddenRail';
import { useDialog } from '@/components/overlay';
import { errText } from '@/features/library/api';
import { signOut } from '@/features/auth/signOut';
import { emailError } from '@/features/auth/authUi';
import { HoldButton } from '@/components/HoldButton';
import { savePrefs } from '@/features/notifications/api';
import { ALL_ON } from '@/features/notifications/data';
import type { Prefs } from '@/features/notifications/data';
import { Toast } from '@/features/notifications/parts';
import { clearProfileCache, saveProfile } from '@/features/profile/api';
import type { Visibility } from '@/features/profile/api';
import { openTour } from '@/features/tour/steps';
import { GROUP, GROUP_ROW, HiddenList, PANEL, RowText, Switch } from '@/features/profile/safetyUi';
import { AddonSettings } from '@/features/addons/AddonSettings';
import { CORAL, EDGE } from '@/features/media/parts';
import { Seg } from '@/components/Seg';
import { supabase } from '@/lib/supabaseClient';
import { CodeBoxes, EMPTY_CODE } from '@/components/CodeBoxes';
import pkg from '../../../package.json';
import { checkForUpdate } from '@/lib/version';
import { UpdateDialog } from './UpdateDialog';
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
  ['privacy', 'Privacy and safety', 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'],
  ['notifications', 'Notifications', 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4'],
  ['addons', 'Add-ons', 'M9 4a2 2 0 014 0v2h5v5h-2a2 2 0 000 4h2v5H5v-5h2a2 2 0 000-4H5V6h4z'],
  ['data', 'Your data', 'M12 3v12M7 10l5 5 5-5M4 20h16'],
  ['about', 'About', 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v6M12 7.5h.01']
] as const;
type Sec = (typeof SECS)[number][0];

const VIS: [Visibility, string, string][] = [
  ['public', 'Public', 'Anyone can see your diary, reviews and shelves.'],
  ['friends', 'Friends', 'Only friends see your diary, reviews and shelves.'],
  ['private', 'Only me', 'Others only see your name and avatar.']
];
const REQ: [RequestRule, string, string][] = [
  ['everyone', 'Everyone', 'Anyone can ask to be friends.'],
  ['fof', 'Friends of friends', 'Only people your friends know can ask.'],
  ['nobody', 'No one', 'Nobody can send you a request.']
];
const VIS_OPTS = VIS.map(([k, l]) => [k, l] as const);
const REQ_OPTS = REQ.map(([k, l]) => [k, l] as const);
const NOTIFS: [keyof Omit<Prefs, 'paused'>, string, string][] = [
  ['requests', 'Friend requests', 'When someone wants to be friends, or accepts.'],
  ['ratings', 'Friends rating things', 'When a friend rates something highly, or picks a new top 4.'],
  ['left', 'Friends leaving you things', 'When a friend leaves a title on your shelf.'],
  ['likes', 'Likes on your reviews', 'When someone likes a review you wrote.'],
  ['addons', 'Friends rating in add-ons', 'When a friend loves something on your add-on shelf too.'],
  ['coming', 'New releases', 'When a title on your shelf comes out.'],
  ['streak', 'Streak reminders', 'A nudge before your streak ends.']
];
const ABOUT: [DocKey, string][] = [['credits', 'TMDB, IGDB, Hardcover'], ['terms', ''], ['privacy', ''], ['guide', '']];
const STR: [string, string][] = [['', 'rgba(244,239,234,.5)'], ['Weak', 'var(--color-coral-soft)'], ['Okay', 'var(--color-gold)'], ['Good', 'var(--color-games-tint)'], ['Strong', 'var(--color-mint)']];
const SCREEN = 'M4 5h16v11H4zM9 20h6M12 16v4';
const DEV_ICON = { desktop: SCREEN, phone: 'M8 3h8a1 1 0 011 1v16a1 1 0 01-1 1H8a1 1 0 01-1-1V4a1 1 0 011-1zM11 18h2' };

const RD = 'text-[14px] text-ink/62';
const OFF = 'cursor-default opacity-45';
const IN = 'mt-2 block h-11 w-full rounded-control border border-ink/20 bg-sunk px-[13px] text-[16px] font-semibold text-ink outline-none! focus:border-coral';
const LBL = 'block w-full max-w-100 text-[14px] font-bold text-ink/72';
const FORM = 'flex flex-col items-start gap-3 border-b border-ink/8 px-5 pb-5.5 pt-4.5';
const H = 'mb-5 text-[26px] font-bold tracking-[-0.015em]';
const HEAD = 'mx-0.5 mb-3 mt-7.5 flex min-h-10 items-center justify-between gap-4';
const IN_ANIM = 'animate-[stIn_.2s_ease-out_both] motion-reduce:animate-none';

const I = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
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
  const [newer, setNewer] = useState('');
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
  const [emailTried, setEmailTried] = useState(false);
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

  const emailWhy = emailError(newEmail) || (newEmail === me?.email ? 'That’s already your email.' : !emailPw ? 'Enter your current password.' : '');
  const emailOk = !emailWhy;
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
          {
            const out = await changePassword(pwCur, pwNew);
            say(out ? 'Password changed. Other devices were logged out.' : 'Password changed, but your other devices could not be logged out. Try that from the list of devices.');
            if (out) setDevices(d => d?.filter(x => x.current) ?? d);
          }
          setPwOpen(false); setPwCur(''); setPwNew(''); setPwAgain('');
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
        <div className={GROUP}>
          <div className={GROUP_ROW}>
            <RowText t="Email" d={me?.email || '…'} />
            <button type="button" className={EDGE} onClick={() => { setEmailOpen(o => !o); setEmailTried(false); setNewEmail(''); setEmailPw(''); }}>{emailOpen ? 'Close' : 'Change'}</button>
          </div>
          {emailOpen && (
            <form className={`${FORM} ${IN_ANIM}`} onSubmit={e => { e.preventDefault(); setEmailTried(!emailOk); if (emailOk) ask({ kind: 'email' }); }}>
              <label className={LBL}>New email<input className={IN} type="email" autoComplete="email" value={newEmail} onChange={e => setNewEmail(e.target.value.trim())} placeholder="you@example.com" /></label>
              <label className={LBL}>Current password<input className={IN} type="password" autoComplete="current-password" value={emailPw} onChange={e => setEmailPw(e.target.value)} placeholder="••••••••" /></label>
              {emailTried && emailWhy && <p role="alert" className="text-[14px] font-bold text-coral-soft">{emailWhy}</p>}
              <span className={RD}>We’ll send a code to the new address, and a heads-up to the old one.</span>
              <div className="flex gap-2.5">
                <button type="button" className={EDGE} onClick={() => setEmailOpen(false)}>Cancel</button>
                <button type="submit" aria-disabled={!emailOk} className={`${CORAL} ${emailOk ? '' : OFF}`}>Send code</button>
              </div>
            </form>
          )}
          {pending && (
            <form className={`${FORM} ${IN_ANIM}`} onSubmit={e => { e.preventDefault(); void confirmCode(); }}>
              <div className={LBL}>
                <span key={step}>
                  {step === 'new' ? <>Enter the 6-digit code we sent to <b className="text-ink">{pending}</b></>
                    : <>One more: enter the code we sent to your current address, <b className="text-ink">{me?.email}</b></>}
                </span>
                <CodeBoxes code={code} setCode={setCode} focusWhen={!!pending && step !== null} className="mt-2 h-13 rounded-card bg-sunk text-title" />
              </div>
              {codeErr && <p role="alert" className="text-[14px] font-bold text-coral-soft">{codeErr}</p>}
              <span className={RD}>Your email doesn’t change until you enter it. The code expires in an hour.</span>
              <div className="flex gap-2.5">
                <button type="button" className={EDGE} onClick={() => { setPending(''); setStep('new'); setCode(EMPTY_CODE); }}>Cancel</button>
                <button type="submit" aria-disabled={!code.every(Boolean) || codeBusy} className={`${CORAL} ${code.every(Boolean) && !codeBusy ? '' : OFF}`}>
                  {codeBusy ? 'Checking…' : 'Confirm'}
                </button>
              </div>
            </form>
          )}
          <div className={GROUP_ROW}>
            <RowText t="Password" d="Changing it signs you out everywhere else." />
            <button type="button" className={EDGE} onClick={() => { setPwOpen(o => !o); setPwCur(''); setPwNew(''); setPwAgain(''); }}>{pwOpen ? 'Close' : 'Change'}</button>
          </div>
          {pwOpen && (
            <form className={`${FORM} ${IN_ANIM}`} onSubmit={e => { e.preventDefault(); if (pwOk) ask({ kind: 'password' }); }}>
              <label className={LBL}>Current password<input className={IN} type="password" autoComplete="current-password" value={pwCur} onChange={e => setPwCur(e.target.value)} /></label>
              <label className={LBL}>New password<input className={IN} type="password" autoComplete="new-password" value={pwNew} onChange={e => setPwNew(e.target.value)} /></label>
              <div className="flex w-full max-w-100 items-center gap-2.5">
                <div className="flex flex-1 gap-1.5" aria-hidden>
                  {[1, 2, 3, 4].map(i => <span key={i} className="h-1.25 flex-1 rounded-sm transition-colors" style={{ background: i <= str ? STR[str][1] : 'rgba(244,239,234,.14)' }} />)}
                </div>
                <span aria-live="polite" className={`${RD} min-w-17.5 text-right`} style={{ color: STR[str][1] }}>{pwNew && pwNew.length < 8 ? 'Too short' : STR[str][0]}</span>
              </div>
              <label className={LBL}>Confirm new password
                <input className={`${IN} ${pwMismatch ? 'border-coral-soft' : ''}`} type="password" autoComplete="new-password" aria-invalid={pwMismatch}
                       aria-describedby={pwMismatch ? 'pw-mismatch' : undefined} value={pwAgain} onChange={e => setPwAgain(e.target.value)} />
              </label>
              {pwMismatch && <p id="pw-mismatch" role="alert" className="text-[14px] font-bold text-coral-soft">The passwords don’t match.</p>}
              <span className={RD}>At least 8 characters. Changing it signs you out everywhere else.</span>
              <div className="flex gap-2.5">
                <button type="button" className={EDGE} onClick={() => setPwOpen(false)}>Cancel</button>
                <button type="submit" aria-disabled={!pwOk} className={`${CORAL} ${pwOk ? '' : OFF}`}>Change password</button>
              </div>
            </form>
          )}
          <div className={GROUP_ROW}>
            <RowText t="Log out" d="Leave RateAnything on this device." />
            <button type="button" className={EDGE} onClick={() => ask({ kind: 'logout' })}>Log out</button>
          </div>
        </div>
        <div className={HEAD}><h3 className="text-[18px] font-bold">Where you’re signed in</h3>{others.length > 0 && <button type="button" className={LINK} onClick={() => ask({ kind: 'others' })}>Log out everywhere else</button>}</div>
        <div className={GROUP}>
          {devices === null && <div className={GROUP_ROW}><span className={RD}>Loading…</span></div>}
          {devices?.map(d => (
            <div key={d.id} className={GROUP_ROW}>
              <span className="text-ink/70"><I d={DEV_ICON[d.kind]} size={20} /></span>
              <RowText t={d.name} d={<span className={d.current ? 'text-[#bff0d2]' : undefined}>{d.current ? 'Active now' : ago(d.lastUsed)}</span>} />
              {d.current
                ? <b className="text-[14px] text-[#bff0d2]">This device</b>
                : <button type="button" className={EDGE} onClick={() => ask({ kind: 'device', dev: d })}>Log out</button>}
            </div>
          ))}
        </div>
    </>
  );

  const privacy = me && (
    <>
      <h2 className={H}>Privacy and safety</h2>
      <div className={GROUP}>
        <div className={GROUP_ROW}>
          <RowText t="Who can see your profile" d={VIS.find(v => v[0] === me.visibility)![2]} />
          <Seg label="Who can see your profile" value={me.visibility} options={VIS_OPTS}
               onPick={v => void patch({ visibility: v }, () => saveProfile(me.id, { visibility: v }))} />
        </div>
        <div className={GROUP_ROW}>
          <RowText t="Who can send you friend requests" d={REQ.find(r => r[0] === me.req)![2]} />
          <Seg label="Who can send you friend requests" value={me.req} options={REQ_OPTS}
               onPick={v => void patch({ req: v }, () => savePrivacy(me.id, { friend_requests: v }))} />
        </div>
        <div className={GROUP_ROW}>
          <RowText t="Show my activity to friends" d="Friends see what you add, rate and finish on their Home and in notifications, and you can be their taste twin." />
          <Switch on={me.share} label="Show my activity to friends" onFlip={() => void patch({ share: !me.share }, () => savePrivacy(me.id, { share_activity: !me.share }))} />
        </div>
      </div>
      <div className={HEAD}><h3 className="text-[18px] font-bold">Blocked and muted</h3></div>
      <HiddenList say={(text, undo) => say(text, undo)} />
    </>
  );

  const setPrefs = (p: Prefs) => me && void patch({ prefs: p }, () => savePrefs(me.id, p));
  const anyNotif = !!me && NOTIFS.some(([k]) => me.prefs[k]);
  const notifications = me && (
    <>
      <h2 className={H}>Notifications</h2>
        <div className={`${GROUP} ${me.prefs.paused ? 'opacity-45' : ''}`}>
          <div className={GROUP_ROW}>
            <RowText t="All notifications" d="Turns everything below on or off." />
            <Switch on={anyNotif && !me.prefs.paused} disabled={me.prefs.paused} label="All notifications"
                    onFlip={() => setPrefs({ ...me.prefs, ...Object.fromEntries(NOTIFS.map(([k]) => [k, !anyNotif])) })} />
          </div>
          {NOTIFS.map(([k, t, d]) => (
            <div key={k} className={GROUP_ROW}>
              <RowText t={t} d={d} />
              <Switch on={me.prefs[k] && !me.prefs.paused} disabled={me.prefs.paused} label={`${t} in app`} onFlip={() => setPrefs({ ...me.prefs, [k]: !me.prefs[k] })} />
            </div>
          ))}
        </div>
        <div className={GROUP}>
          <div className={GROUP_ROW}>
            <RowText t="Pause all notifications" d="Nothing in the app until you turn this off." />
            <Switch on={me.prefs.paused} label="Pause all notifications" onFlip={() => setPrefs({ ...me.prefs, paused: !me.prefs.paused })} />
          </div>
        </div>
    </>
  );

  const data = (
    <>
      <h2 className={H}>Your data</h2>
        <div className={GROUP}>
          <div className={GROUP_ROW}>
            <RowText t="Download your data" d={
              exp === 'ready' ? 'Ready. Everything as JSON, and your library as CSV.'
              : exp === 'busy' ? 'We’re packing it up.'
              : 'A copy of your ratings, reviews, shelves, diary, friends and the add-on titles on this computer.'} />
            {exp === 'idle' && <button type="button" className={EDGE} onClick={() => void startExport()}>Request download</button>}
            {exp === 'busy' && (
              <span className={`${RD} flex items-center gap-2`}>
                <span aria-hidden className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/70 border-r-transparent motion-reduce:animate-none" /> Preparing…
              </span>
            )}
            {exp === 'ready' && exported.current && (
              <span className="flex gap-2">
                <button type="button" className={CORAL} onClick={() => download(`rateanything-${me?.username}.json`, JSON.stringify(exported.current, null, 2), 'application/json')}>Download .json</button>
                <button type="button" className={EDGE} onClick={() => download(`rateanything-${me?.username}-library.csv`, toCsv(exported.current!.library), 'text/csv')}>.csv</button>
              </span>
            )}
          </div>
        </div>
        <div className={GROUP}>
          <div className={GROUP_ROW}>
            <RowText t="Delete your account" d="Deletes everything straight away: ratings, reviews, shelves, diary and friends. This can’t be undone." />
            <button type="button" className={`${EDGE} text-coral-soft`} onClick={() => ask({ kind: 'delete' })}>Delete account…</button>
          </div>
        </div>
    </>
  );

  const doc = sub && sub in DOCS ? (sub as DocKey) : null;
  const about = doc ? (
    <div className={IN_ANIM} key={doc}>
      <button type="button" onClick={() => go('about')} className={`${LINK} mb-4.5`}>‹ About</button>
      <LegalDoc which={doc} onLink={to => (to === 'data' ? go('data') : go('about', to))} />
    </div>
  ) : (
    <>
      <h2 className={H}>About</h2>
        <div className={GROUP}>
          <button type="button" onClick={openTour} className={`${GROUP_ROW} group min-h-16.5! cursor-pointer`}>
            <b className="flex-1 text-[16px] underline-offset-4 group-hover:underline">Guided tour</b>
            <span className={RD}>About a minute</span>
            <span aria-hidden className="text-[22px] text-ink/60">›</span>
          </button>
          {ABOUT.map(([k, meta]) => (
            <button key={k} type="button" onClick={() => go('about', k)} className={`${GROUP_ROW} group min-h-16.5! cursor-pointer`}>
              <b className="flex-1 text-[16px] underline-offset-4 group-hover:underline">{DOCS[k].title}</b>
              <span className={RD}>{meta || DOCS[k].meta.replace('Last updated', 'Updated')}</span>
              <span aria-hidden className="text-[22px] text-ink/60">›</span>
            </button>
          ))}
        </div>
        <div className={HEAD}>
          <span role="status" className={`text-[15px] ${upd === 'error' ? 'text-coral-soft' : 'text-ink/62'}`}>{updMsg || `RateAnything ${pkg.version}`}</span>
          <button
            type="button"
            disabled={upd === 'checking'}
            onClick={async () => {
              setUpd('checking');
              setUpdMsg('');
              void refreshStatus();
              const res = await checkForUpdate();
              if (res.kind === 'available') {
                setUpd('idle');
                setNewer(res.version);
              } else if (res.kind === 'browser') {
                setUpd('idle');
              } else if (res.kind === 'up_to_date') {
                setUpd('latest');
                setUpdMsg('You’re on the latest version.');
              } else if (res.kind === 'error') {
                setUpd('error');
                setUpdMsg(res.message);
              }
            }}
            className={EDGE}
          >
            {upd === 'checking' ? 'Checking…' : 'Check for updates'}
          </button>
        </div>
        {newer && <UpdateDialog version={newer} onClose={() => setNewer('')} />}
    </>
  );

  const body = loadErr ? <p className="text-[16px] text-coral-soft">{loadErr}</p>
    : sec === 'account' ? account
    : !me ? <p className={RD}>Loading…</p>
    : sec === 'privacy' ? privacy
    : sec === 'notifications' ? notifications
    : sec === 'addons' ? <AddonSettings say={say} />
    : sec === 'data' ? data
    : about;

  return (
    <>
      <HiddenRail label="Back to profile" onBack={() => (opener === 'profile' ? navigate(-1) : navigate('/profile'))} />
      <div className="grid h-full grid-cols-[270px_minmax(0,1fr)] overflow-y-auto bg-ground text-ink scrollbar-thin max-[1180px]:grid-cols-[226px_minmax(0,1fr)]">
        <aside className="sticky top-0 h-full border-r border-ink/9 pb-6 pl-11.5 pr-5.5 pt-9 max-[1180px]:pl-11.5 max-[1180px]:pr-2 max-[1180px]:pt-7 [&_svg]:shrink-0">
          <h1 className="mb-6 text-[26px] font-bold leading-tight tracking-[-0.02em]">Settings</h1>
          <nav aria-label="Settings" className="-ml-3.5 flex flex-col gap-0.75">
            {SECS.map(([k, l, icon]) => (
              <button key={k} type="button" aria-current={sec === k ? 'page' : undefined} onClick={() => go(k)}
                      className={`flex h-11 cursor-pointer items-center gap-[13px] whitespace-nowrap rounded-card px-3.5 text-left text-[15px] font-bold transition-colors ${
                        sec === k ? 'bg-[#221d1e] text-ink [&_svg]:text-coral' : 'text-ink/66 hover:text-ink'}`}>
                <I d={icon} size={19} /> {l}
              </button>
            ))}
          </nav>
        </aside>
        <div className="min-w-0 px-14 pb-20 pt-10 max-[1180px]:px-7">
          <div key={`${sec}/${sub ?? ''}`} className={`max-w-190 ${IN_ANIM}`}>{body}</div>
        </div>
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
      {toast && <Toast text={toast.text} onUndo={toast.undo} ms={4000} onClose={() => setToast(null)} />}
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
    password: { t: 'Change your password?', a: 'Change password', l: ['You’ll stay logged in here.', `Every other device gets logged out${others ? ` (${others} right now).` : '.'}`] },
    device: { t: `Log out of ${modal.kind === 'device' ? modal.dev.name : ''}?`, a: 'Log out', l: ['Whoever is using it will have to log in again within the hour.', 'Nothing on your account is lost.'] },
    others: { t: 'Log out everywhere else?', a: `Log out ${others} ${others === 1 ? 'device' : 'devices'}`, l: ['Every device except this one gets logged out.', 'If you don’t recognise one of them, change your password too.'] },
    logout: { t: 'Log out of RateAnything?', a: 'Log out', no: 'Cancel', l: ['You can log back in at any time. Nothing on your account is lost.'] },
    delete: { t: 'Delete your account?', a: 'Hold to delete forever', l: ['Hold the button down until it’s full, and your account is deleted.', 'Your ratings, reviews, shelves, diary and friends are gone for good.', 'There’s no way to get any of it back. Download your data first if you want a copy.'] }
  }[modal.kind] as { t: string; a: string; no?: string; l: string[] };
  const blocked = busy || (modal.kind === 'delete' && (delName.trim().toLowerCase() !== username || !delPw));

  return (
    <div className="fixed inset-x-0 bottom-0 top-7 z-60 flex items-center justify-center p-4">
      <div aria-hidden className="absolute inset-0 animate-[stFade_.15s_ease-out_both] bg-[rgba(9,7,8,.78)] motion-reduce:animate-none" onClick={onClose} />
      <div ref={panel} role="alertdialog" aria-modal="true" aria-labelledby="st-mt"
           className={PANEL} style={{ width: 520 }}>
        <h3 id="st-mt" className="text-[26px] font-bold leading-[1.15] tracking-[-0.02em] [overflow-wrap:anywhere]">{c.t}</h3>
        {c.l.length > 0 && (
          <ul className="flex flex-col gap-2 text-[16px] leading-[1.45] text-ink/78">
            {c.l.map(t => <li key={t} className="flex gap-2.5"><span aria-hidden className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-ink/50" />{t}</li>)}
          </ul>
        )}
        {modal.kind === 'delete' && (
          <>
            <label className={`${LBL} max-w-none`}><span>Type <b className="text-ink">{username}</b> to confirm</span>
              <input className={IN} type="text" autoComplete="off" spellCheck={false} value={delName} onChange={e => setDelName(e.target.value)} />
            </label>
            <label className={`${LBL} max-w-none`}>Password<input className={IN} type="password" autoComplete="current-password" value={delPw} onChange={e => setDelPw(e.target.value)} /></label>
          </>
        )}
        {error && <p role="alert" className="text-[14px] font-bold text-coral-soft">{error}</p>}
        <div className="flex justify-end gap-2.5">
          <button type="button" className={EDGE} onClick={onClose}>{c.no ?? 'Cancel'}</button>
          {modal.kind === 'delete' ? <HoldButton label={c.a} busyLabel="Working…" busy={busy} disabled={blocked && !busy} onHold={onConfirm} /> : (
            <button type="button" aria-disabled={blocked} className={`${CORAL} ${blocked ? OFF : ''}`} onClick={() => !blocked && onConfirm()}>
              {busy ? 'Working…' : c.a}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
