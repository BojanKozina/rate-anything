import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ClipboardEvent, FormEvent, KeyboardEvent } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { BTN, CODE_LEN, EMPTY_CODE, LABEL, LINK, Back, Header, Note, Pane } from './authUi';
import { Check } from '@/components/icons';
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
  const boxes = useRef<Array<HTMLInputElement | null>>([]);

  const focusBox = (i: number) => {
    const el = boxes.current[i];
    if (el) {
      el.focus();
      el.select();
    }
  };

  // arriving resets the form and focuses the first box once the 550ms slide has landed
  useEffect(() => {
    if (!active) return;
    setCode(EMPTY_CODE);
    setTried(false);
    setResent(false);
    setErr('');
    const t = setTimeout(() => focusBox(0), 560);
    return () => clearTimeout(t);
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

  function onChange(i: number, e: ChangeEvent<HTMLInputElement>) {
    const v = e.target.value.replace(/\D/g, '').slice(-1);
    const next = [...code];
    next[i] = v;
    setCode(next);
    if (v && i < CODE_LEN - 1) focusBox(i + 1);
  }
  function onKeyDown(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !code[i] && i > 0) {
      const next = [...code];
      next[i - 1] = '';
      setCode(next);
      focusBox(i - 1);
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && i > 0) {
      focusBox(i - 1);
      e.preventDefault();
    } else if (e.key === 'ArrowRight' && i < CODE_LEN - 1) {
      focusBox(i + 1);
      e.preventDefault();
    }
  }
  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const digits = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, CODE_LEN).split('');
    if (!digits.length) return;
    e.preventDefault();
    setCode(EMPTY_CODE.map((_, k) => digits[k] || ''));
    focusBox(Math.min(digits.length, CODE_LEN - 1));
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
          <div className="flex gap-2.5">
            {code.map((d, i) => (
              <input
                key={i}
                ref={el => { boxes.current[i] = el; }}
                value={d}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={1}
                aria-label={`Digit ${i + 1}`}
                onFocus={e => e.target.select()}
                onChange={e => onChange(i, e)}
                onKeyDown={e => onKeyDown(i, e)}
                onPaste={onPaste}
                className={`h-16 min-w-0 flex-1 rounded-card border bg-sunk text-center text-section font-bold text-white caret-coral outline-none transition-[border-color,box-shadow] duration-150 focus:border-coral focus:shadow-ring ${
                  missing && !d ? 'border-coral-soft' : d ? 'border-ink-faint/45' : 'border-line'
                }`}
              />
            ))}
          </div>
          <Note msg={missing} bad />
          <Note msg={err} bad />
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
