import { Check } from '@/components/icons';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { BTN, FIELD, LABEL, TOGGLE, Header, Note, Pane, border, focusBad } from './authUi';

type Props = { active: boolean; onDone: () => void };

export default function ResetPane({ active, onDone }: Props) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [tried, setTried] = useState(false);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!active) return;
    setPw('');
    setPw2('');
    setTried(false);
    setDone(false);
    setErr('');
  }, [active]);

  const errs = {
    pw: pw.length < 8 ? 'Use at least 8 characters.' : '',
    pw2: !pw2 ? 'Repeat your new password.' : pw2 !== pw ? 'Passwords don’t match.' : ''
  };
  const bad = (k: keyof typeof errs) => (tried ? errs[k] : '');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    setErr('');
    if (errs.pw || errs.pw2) return void focusBad(e.currentTarget as HTMLElement);
    setLoading(true);
    // verifyOtp on the previous screen left a recovery session, which is what authorises this
    const { error } = await supabase.auth.updateUser({ password: pw });
    setLoading(false);
    if (error) return setErr(error.message);
    // whoever knew the old password is out; the new one is saved even if this can't be reached
    void supabase.auth.signOut({ scope: 'others' });
    setDone(true);
    setTimeout(onDone, 1200);
  }

  return (
    <Pane active={active}>
      <form noValidate onSubmit={submit} className="flex w-full flex-col gap-5.5">
        <div className="mb-2">
          <Header title="Set a new password" sub="Choose something you haven’t used here before." />
        </div>

        <label className="flex flex-col gap-2">
          <span className={LABEL}>New password</span>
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
          <span className={LABEL}>Confirm new password</span>
          <input
            type={show ? 'text' : 'password'} autoComplete="new-password" placeholder="••••••••"
            value={pw2} onChange={e => setPw2(e.target.value)}
            aria-invalid={!!bad('pw2')}
            className={`ra-field px-3.5 ${FIELD} ${border(!!bad('pw2'))}`}
          />
          <Note msg={bad('pw2')} bad />
        </label>

        <Note msg={err} bad alert />

        <button type="submit" disabled={loading || done} className={BTN}>
          {done ? (
            <span className="inline-flex items-center justify-center gap-1.5">Password updated<Check size={15} /></span>
          ) : loading ? 'Saving…' : 'Save new password'}
        </button>
      </form>
    </Pane>
  );
}
