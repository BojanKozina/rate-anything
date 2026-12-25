import logoSquare from '@/assets/logo-square.svg';
import { Suspense, lazy, useState } from 'react';
import { Navigate } from 'react-router';
import { useSession } from './useSession';
// both are decoration: the form must be usable before either arrives
const PatternWaves = lazy(() => import('@/components/PatternWaves'));
const RotatingText = lazy(() => import('@/components/RotatingText'));
import { MODES } from './authUi';
import type { Mode } from './authUi';
import LoginPane from './LoginPane';
import SignupPane from './SignupPane';
import ForgotPane from './ForgotPane';
import CodePane from './CodePane';
import ConfirmedPane from './ConfirmedPane';
import ResetPane from './ResetPane';
import { LegalFooter } from '@/features/settings/LegalDoc';

export default function AuthPage() {
  const signedIn = useSession();
  const [mode, setMode] = useState<Mode>('login');
  // the only state the panes share: login prefills forgot, reset hands the address back
  const [email, setEmail] = useState('');
  const [fpEmail, setFpEmail] = useState('');
  const [newAccount, setNewAccount] = useState({ email: '', username: '' });

  const idx = MODES.indexOf(mode);

  // an already-signed-in user should never be shown the login form
  if (signedIn === null) return <div className="h-full w-full bg-ground" />;
  // the right code already signs them in, but the new password, or the welcome, still has to come
  const midway = mode === 'code' || mode === 'reset' || mode === 'confirm' || mode === 'confirmed';
  if (signedIn && !midway) return <Navigate to="/home" replace />;

  return (
    <div className="relative isolate grid h-full w-full grid-cols-3">
      <Suspense fallback={null}>
        <div className="absolute inset-0 -z-10">
          <PatternWaves
            color="#2E4540"
            backgroundColor="#0B0909"
            cursorStrength={0.025}
            markSize={0.75}
            speed={0.45}
          />
        </div>
      </Suspense>
      {/* Chrome autofill repaints inputs, and text-wrap has no Tailwind utility; both need real CSS. */}
      <style>{`
        .ra-field:-webkit-autofill,
        .ra-field:-webkit-autofill:hover,
        .ra-field:-webkit-autofill:focus {
          -webkit-box-shadow: 0 0 0 40px var(--color-sunk) inset;
          -webkit-text-fill-color: var(--color-ink);
        }
        .ra-pretty { text-wrap: pretty; }
      `}</style>

      {/*Logo side */}
      <div className="@container col-span-2 min-w-0 overflow-hidden flex items-center justify-start gap-[5cqi] p-[7.5cqi]">

        <img
          className="max-w-1/3 shrink-0"
          src={logoSquare}
          alt="RateAnything logo"
        />

        <div className="flex min-w-0 items-center gap-7.5 text-[8cqi] font-bold text-white">
          Rate

          <Suspense fallback={<span className="opacity-0">Games</span>}>
          <RotatingText
            texts={['Games', 'Movies', 'Books', 'Anything!']}
            rotationInterval={2000}
            loop={false}
          />
          </Suspense>
        </div>

      </div>

      {/* Auth panel */}
      <div className="relative flex min-w-0 flex-col overflow-hidden border-l border-white/8 bg-ground/72 text-white backdrop-blur-[14px]">
        <div
          className="flex min-h-0 flex-1 transition-transform duration-550 ease-[cubic-bezier(.65,0,.25,1)] motion-reduce:transition-none"
          style={{
            width: `${MODES.length * 100}%`,
            transform: `translateX(-${idx * (100 / MODES.length)}%)`
          }}
        >
          <LoginPane active={idx === 0} email={email} setEmail={setEmail} go={setMode} />
          <SignupPane
            active={idx === 1}
            go={setMode}
            onNeedsConfirm={(e, u) => {
              setNewAccount({ email: e, username: u });
              setMode('confirm');
            }}
          />
          <CodePane
            active={idx === 2}
            email={newAccount.email}
            kind="signup"
            go={setMode}
            onVerified={() => setMode('confirmed')}
          />
          <ConfirmedPane active={idx === 3} username={newAccount.username} go={setMode} />
          <ForgotPane
            active={idx === 4}
            loginEmail={email}
            email={fpEmail}
            setEmail={setFpEmail}
            go={setMode}
            onSent={() => setMode('code')}
          />
          <CodePane
            active={idx === 5}
            email={fpEmail}
            kind="recovery"
            go={setMode}
            onVerified={() => setMode('reset')}
          />
          <ResetPane
            active={idx === 6}
            onDone={() => {
              setEmail(fpEmail || email);
              setMode('login');
            }}
          />
        </div>
        <div className="shrink-0 pb-3 pt-1.5"><LegalFooter /></div>
      </div>

    </div>
  );
}
