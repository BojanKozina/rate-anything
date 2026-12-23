import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { BTN, Back, CODE_LEN, FIELD, LABEL, Header, Note, Pane, border, emailError, focusBad } from './authUi';
import type { Mode } from './authUi';

type Props = {
  active: boolean;
  loginEmail: string;
  email: string;
  setEmail: (v: string) => void;
  go: (m: Mode) => void;
  onSent: () => void;
};

export default function ForgotPane({ active, loginEmail, email, setEmail, go, onSent }: Props) {
  const [tried, setTried] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!active) setErr('');
  }, [active]);

  const invalid = emailError(email);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    setErr('');
    if (invalid) return void focusBad(e.currentTarget as HTMLElement);
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    setLoading(false);
    // Supabase returns success for unknown emails on purpose, so there is nothing
    // to branch on here: an unknown address simply never receives a code.
    if (error) return setErr(error.message);
    onSent();
  }

  return (
    <Pane active={active}>
      <form noValidate onSubmit={submit} className="flex w-full flex-col gap-5.5">
        <Back onClick={() => go('login')}>Back to log in</Back>
        <div className="mb-2">
          <Header
            title="Forgot password"
            sub={`Enter the email on your account and we’ll send you a ${CODE_LEN}-digit code.`}
          />
        </div>

        <label className="flex flex-col gap-2">
          <span className={LABEL}>Email</span>
          <input
            type="email" autoComplete="email" placeholder="you@example.com"
            value={email}
            onFocus={() => !email && loginEmail && setEmail(loginEmail)}
            onChange={e => setEmail(e.target.value)}
            aria-invalid={!!(tried && invalid)}
            className={`ra-field px-3.5 ${FIELD} ${border(!!(tried && invalid))}`}
          />
          <Note msg={tried ? invalid : ''} bad />
        </label>

        <Note msg={err} bad alert />

        <button type="submit" disabled={loading} className={BTN}>
          {loading ? 'Sending…' : 'Send code'}
        </button>
      </form>
    </Pane>
  );
}
