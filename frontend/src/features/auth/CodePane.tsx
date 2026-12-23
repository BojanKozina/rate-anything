import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { BTN, CODE_LEN, EMPTY_CODE, LABEL, LINK, Back, Header, Note, Pane } from './authUi';
import { Check } from '@/components/icons';
import { CodeBoxes } from '@/components/CodeBoxes';
import type { Mode } from './authUi';

// the two flows differ only in the OTP type, the resend call and three strings
const COPY = {
  recovery: { back: 'Use a different email', backTo: 'forgot' as Mode, submit: 'Reset password', busy: 'Checking…' },
  signup: { back: 'Back to sign up', backTo: 'signup' as Mode, submit: 'Confirm account', busy: 'Confirming…' }
};

type Props = {
  active: boolean;
  email: string;
  kind: 'recovery' | 'signup';
  go: (m: Mode) => void;
  onVerified: () => void;
};

export default function CodePane({ active, email, kind, go, onVerified }: Props) {
  const copy = COPY[kind];
  const [code, setCode] = useState<string[]>(EMPTY_CODE);
  const [tried, setTried] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resent, setResent] = useState(false);
  const [err, setErr] = useState('');

  // arriving resets the form; CodeBoxes focuses the first box once the 550ms slide lands
  useEffect(() => {
    if (!active) return;
    setCode(EMPTY_CODE);
    setTried(false);
    setResent(false);
    setErr('');
  }, [active]);

  const filled = code.every(Boolean);
  const missing = tried && !filled ? `Enter all ${CODE_LEN} digits.` : '';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    setErr('');
    if (!filled) return;
    setLoading(true);
    const { error } = await supabase.auth.verifyOtp({
      email,
      token: code.join(''),
      type: kind
    });
    setLoading(false);
    if (error) return setErr(error.message);
    onVerified();
  }

  async function resend() {
    setErr('');
    const { error } =
      kind === 'recovery'
        ? await supabase.auth.resetPasswordForEmail(email)
        : await supabase.auth.resend({ type: 'signup', email });
    if (error) return setErr(error.message);
    setResent(true);
  }

  return (
    <Pane active={active}>
      <form noValidate onSubmit={submit} className="flex w-full flex-col gap-5.5">
        <Back onClick={() => go(copy.backTo)}>{copy.back}</Back>
        <div className="mb-2">
          <Header
            title="Code sent"
            sub={<>We sent a {CODE_LEN}-digit code to <strong className="font-semibold text-white">{email}</strong>. Enter it below.</>}
          />
        </div>

        <div className="flex flex-col gap-2">
          <span className={LABEL}>Verification code</span>
          <CodeBoxes code={code} setCode={setCode} missing={!!missing} focusWhen={active} focusDelay={560} />
          <Note msg={missing} bad alert />
          <Note msg={err} bad alert />
        </div>

        <button type="submit" disabled={loading} className={BTN}>
          {loading ? copy.busy : copy.submit}
        </button>

        <p className="text-center text-body text-ink-muted">
          Didn’t get it?{' '}
          <button type="button" onClick={resend} className={`font-semibold ${LINK}`}>
            {resent ? <span className="inline-flex items-center gap-1">Sent again<Check size={13} /></span> : 'Resend code'}
          </button>
        </p>
      </form>
    </Pane>
  );
}
