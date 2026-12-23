import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { getRemember, setRemember, supabase } from '@/lib/supabaseClient';
import { BTN, FIELD, LABEL, LINK, TOGGLE, Header, Note, Pane, border, emailError, focusBad } from './authUi';
import type { Mode } from './authUi';

type Props = {
  active: boolean;
  email: string;
  setEmail: (v: string) => void;
  go: (m: Mode) => void;
};

export default function LoginPane({ active, email, setEmail, go }: Props) {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [remember, setRememberState] = useState(getRemember);
  const [show, setShow] = useState(false);
  const [tried, setTried] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  // leaving the screen drops its messages
  useEffect(() => {
    if (!active) setErr('');
  }, [active]);

  const errs = { email: emailError(email), pw: !password ? 'Enter your password.' : '' };
  const bad = (k: keyof typeof errs) => (tried ? errs[k] : '');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    setErr('');
    if (errs.email || errs.pw) return void focusBad(e.currentTarget as HTMLElement);
    setLoading(true);
    setRemember(remember); // must precede sign-in: it picks the session's storage
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    // the password was right, but a dev suspended the account
    if (error?.code === 'user_banned') return navigate('/suspended');
    if (error) return setErr(error.message);
    navigate('/home');
  }

  return (
    <Pane active={active}>
      <form noValidate onSubmit={submit} className="flex w-full flex-col gap-5.5">
        <div className="mb-2">
          <Header title="Log in" sub="Pick up your shelf where you left it." />
        </div>

        <label className="flex flex-col gap-2">
          <span className={LABEL}>Email</span>
          <input
            type="email" autoComplete="email" placeholder="you@example.com"
            value={email} onChange={e => setEmail(e.target.value)}
            aria-invalid={!!bad('email')}
            className={`ra-field px-3.5 ${FIELD} ${border(!!bad('email'))}`}
          />
          <Note msg={bad('email')} bad />
        </label>

        {/* a div, not a label: a label wrapping these buttons made "Password" click Forgot */}
        <div className="flex flex-col gap-2">
          <span className="flex items-baseline justify-between">
            <label htmlFor="login-password" className={LABEL}>Password</label>
            <button type="button" onClick={() => go('forgot')} className={`min-h-6 text-meta ${LINK}`}>
              Forgot password?
            </button>
          </span>
          <span className="relative flex">
            <input
              id="login-password"
              type={show ? 'text' : 'password'} autoComplete="current-password" placeholder="••••••••"
              value={password} onChange={e => setPassword(e.target.value)}
              aria-invalid={!!bad('pw')}
              aria-describedby="login-password-error"
              className={`ra-field pl-3.5 pr-16 ${FIELD} ${border(!!bad('pw'))}`}
            />
            <button type="button" onClick={() => setShow(v => !v)} className={TOGGLE}>
              {show ? 'Hide' : 'Show'}
            </button>
          </span>
          <Note id="login-password-error" msg={bad('pw')} bad />
        </div>

        <label className="flex min-h-6 cursor-pointer select-none items-center gap-2.5 text-meta text-ink-muted">
          <input
            type="checkbox"
            checked={remember}
            onChange={e => setRememberState(e.target.checked)}
            className="h-4 w-4 cursor-pointer rounded-control accent-coral"
          />
          Remember me
        </label>

        <Note msg={err} bad alert />

        <button type="submit" disabled={loading} className={BTN}>
          {loading ? 'Logging in…' : 'Log in'}
        </button>

        <p className="text-center text-body text-ink-muted">
          New here?{' '}
          <button type="button" onClick={() => go('signup')} className={`font-semibold ${LINK}`}>
            Create an account
          </button>
        </p>
      </form>
    </Pane>
  );
}
