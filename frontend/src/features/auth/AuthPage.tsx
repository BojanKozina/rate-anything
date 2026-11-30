import { useState } from 'react';
import { Navigate } from 'react-router';
import { useSession } from './useSession';
import RotatingText from '@/components/RotatingText';
import { MODES } from './authUi';
import type { Mode } from './authUi';
import LoginPane from './LoginPane';
import SignupPane from './SignupPane';
import ForgotPane from './ForgotPane';
import CodePane from './CodePane';
import ConfirmedPane from './ConfirmedPane';
import ResetPane from './ResetPane';

export default function AuthPage() {
  const signedIn = useSession();
  const [mode, setMode] = useState<Mode>('login');
  // the only state the panes share: login prefills forgot, reset hands the address back
  const [email, setEmail] = useState('');
  const [fpEmail, setFpEmail] = useState('');
  const [newAccount, setNewAccount] = useState({ email: '', username: '' });

  const idx = MODES.indexOf(mode);

  // an already-signed-in user should never be shown the login form
  if (signedIn === null) return <div className="h-full w-full bg-[#0B0909]" />;
  if (signedIn) return <Navigate to="/home" replace />;

  return (
    <div className="grid h-full w-full grid-cols-3">
      {/* Chrome autofill repaints inputs, and text-wrap has no Tailwind utility; both need real CSS. */}
      <style>{`
        .ra-field:-webkit-autofill,
        .ra-field:-webkit-autofill:hover,
        .ra-field:-webkit-autofill:focus {
          -webkit-box-shadow: 0 0 0 40px #161212 inset;
          -webkit-text-fill-color: #fff;
        }
        .ra-pretty { text-wrap: pretty; }
      `}</style>

      {/*Logo side */}
      <div className="@container col-span-2 min-w-0 overflow-hidden flex items-center justify-start gap-[5cqi] p-[7.5cqi]">

        <img
          className="max-w-1/3 shrink-0"
          src="/Logo/Logo%20Square/SVG/Logo%20Square_512px.svg"
          alt="RateAnything logo"
        />

        <div className="flex min-w-0 items-center gap-7.5 text-[8cqi] font-bold text-white">
          Rate

          <RotatingText
            texts={['Games', 'Movies', 'Books', 'Anything!']}
            rotationInterval={2000}
            loop={false}
          />
        </div>

      </div>

      {/* Auth panel */}
      <div className="relative min-w-0 overflow-hidden border-l border-white/8 bg-[#0B0909]/72 font-['Segoe_UI',system-ui,sans-serif] text-white backdrop-blur-[14px]">
        <div
          className="flex h-full transition-transform duration-550 ease-[cubic-bezier(.65,0,.25,1)]"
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
      </div>

    </div>
  );
}
