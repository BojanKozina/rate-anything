import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { BTN, Back, FIELD, LABEL, LINK, TOGGLE, Header, Note, Pane, border, emailError, focusBad } from './authUi';
import { NAME_MAX, checkName, cleanName } from '@/features/profile/data';
import type { Mode } from './authUi';

type Props = {
  active: boolean;
  go: (m: Mode) => void;
  onNeedsConfirm: (email: string, username: string) => void;
};

export default function SignupPane({ active, go, onNeedsConfirm }: Props) {
  const [user, setUser] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [tried, setTried] = useState(false);
  const [adult, setAdult] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');

  useEffect(() => {
    if (!active) {
      setErr('');
      setOk('');
    }
  }, [active]);

  const errs = {
    user: !user
      ? 'Pick a username.'
      // the same rules as renaming later, and as the database's own check
      : checkName(user, '', false).ok
        ? ''
        : checkName(user, '', false).msg.replace(/\.?$/, '.'),
    email: emailError(email),
    pw: pw.length < 8 ? 'Use at least 8 characters.' : '',
    pw2: !pw2 ? 'Repeat your password.' : pw2 !== pw ? 'Passwords don’t match.' : '',
    adult: adult ? '' : 'You need to be at least 16 to make an account.'
  };
  const bad = (k: keyof typeof errs) => (tried ? errs[k] : '');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    setErr('');
    if (errs.user || errs.email || errs.pw || errs.pw2 || errs.adult) return void focusBad(e.currentTarget as HTMLElement);
    setLoading(true);
    const { data, error } = await supabase.auth.signUp({
      email,
      password: pw,
      // the database refuses a signup without over_16, so this box is not just UI
      options: { data: { username: user, over_16: true } }
    });
    setLoading(false);
    if (error) {
      // the profiles trigger enforces username uniqueness; surface it as a field problem
      return setErr(/duplicate key|unique constraint/i.test(error.message)
        ? 'That username is taken.'
        : error.message);
    }
    // Supabase masks an already-registered email as a user with no identities.
    if (!data.user?.identities?.length) return setErr('That email is already registered.');
    // no session means email confirmation is on, so collect the code next
    if (!data.session) return onNeedsConfirm(email, user);
    setOk(`Account created — welcome, ${user}.`);
  }

  return (
    <Pane active={active}>
      <form noValidate onSubmit={submit} className="flex w-full flex-col gap-4.5">
        <Back onClick={() => go('login')}>Back to log in</Back>
        <div className="mb-1.5">
          <Header title="Create your account" sub="One shelf for everything you play, watch and read." />
        </div>

        <label className="flex flex-col gap-2">
          <span className={LABEL}>Username</span>
          <input
            autoComplete="username" placeholder="shelfkeeper"
            value={user} onChange={e => setUser(cleanName(e.target.value))} maxLength={NAME_MAX}
            aria-invalid={!!bad('user')}
            className={`ra-field px-3.5 ${FIELD} ${border(!!bad('user'))}`}
          />
          <Note msg={bad('user') || 'Shown on your public profile.'} bad={!!bad('user')} />
        </label>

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

        <label className="flex flex-col gap-2">
          <span className={LABEL}>Password</span>
          <span className="relative flex">
            <input
              type={show ? 'text' : 'password'} autoComplete="new-password" placeholder="••••••••"
              value={pw} onChange={e => setPw(e.target.value)}
              aria-invalid={!!bad('pw')}
              className={`ra-field pl-3.5 pr-16 ${FIELD} ${border(!!bad('pw'))}`}
            />
            <button type="button" onClick={() => setShow(v => !v)} className={TOGGLE}>
              {show ? 'Hide' : 'Show'}
            </button>
          </span>
          <Note msg={bad('pw') || 'At least 8 characters.'} bad={!!bad('pw')} />
        </label>

        <label className="flex flex-col gap-2">
          <span className={LABEL}>Confirm password</span>
          <input
            type={show ? 'text' : 'password'} autoComplete="new-password" placeholder="••••••••"
            value={pw2} onChange={e => setPw2(e.target.value)}
            aria-invalid={!!bad('pw2')}
            className={`ra-field px-3.5 ${FIELD} ${border(!!bad('pw2'))}`}
          />
          <Note msg={bad('pw2')} bad />
        </label>

        <label className="flex cursor-pointer items-start gap-2.5 text-body text-ink-muted">
          <input type="checkbox" checked={adult} onChange={e => setAdult(e.target.checked)} required
                 aria-invalid={!!bad('adult')} aria-describedby="signup-adult-error" className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-coral" />
          <span>I’m at least 16 years old.</span>
        </label>
        <Note id="signup-adult-error" msg={bad('adult')} bad />

        <Note msg={err} bad alert />
        <Note msg={ok} bad={false} alert />

        <button type="submit" disabled={loading} className={BTN}>
          {loading ? 'Creating account…' : 'Create account'}
        </button>

        <p className="m-0 text-center text-meta text-ink-muted">
          By making an account you agree to the{' '}
          <a href="#/terms" className={LINK}>Terms</a> and <a href="#/privacy" className={LINK}>Privacy policy</a>.
        </p>

        <p className="text-center text-body text-ink-muted">
          Already have an account?{' '}
          <button type="button" onClick={() => go('login')} className={`font-semibold ${LINK}`}>
            Log in
          </button>
        </p>
      </form>
    </Pane>
  );
}
