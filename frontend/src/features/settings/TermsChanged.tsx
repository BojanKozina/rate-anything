import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { CORAL } from '@/features/media/parts';
import { Modal } from '@/features/profile/safetyUi';
import { supabase } from '@/lib/supabaseClient';
import { CHANGE } from './docs';
import type { DocKey } from './docs';
import { LegalDoc } from './LegalDoc';

const KEY = `terms:${CHANGE.id}`;
/** Said once to each account, on whichever computer comes first, and never to one that agreed to the new text on signing up. */
export async function unread(): Promise<boolean> {
  const user = (await supabase.auth.getSession()).data.session?.user;
  if (!user || user.created_at.slice(0, 10) >= CHANGE.id) return false;
  const { data, error } = await supabase.from('notification_seen').select('key').eq('user_id', user.id).eq('key', KEY).maybeSingle();
  if (error) throw error;
  return !data;
}

export function TermsChanged() {
  const navigate = useNavigate();
  const [on, setOn] = useState(false);
  const [reading, setReading] = useState<DocKey | null>(null);
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    // after the opening animation, and never on top of another question
    const wait = () => {
      if (!alive) return;
      if ((location.hash.startsWith('#/home') && sessionStorage.getItem('loaderPlayed') !== '1') || document.querySelector('[aria-modal=true]')) timer = setTimeout(wait, 400);
      else setOn(true);
    };
    void unread().then(is => is && wait(), e => console.warn('[RateAnything] terms', e));
    return () => { alive = false; clearTimeout(timer); };
  }, []);
  useEffect(() => { if (on) go.current?.focus(); }, [on, reading]);
  if (!on) return null;

  const done = () => {
    setOn(false);
    void supabase.auth.getSession().then(async ({ data }) => {
      const id = data.session?.user.id;
      if (!id) return;
      const { error } = await supabase.from('notification_seen').upsert({ user_id: id, key: KEY, read_at: new Date().toISOString() }, { onConflict: 'user_id,key' });
      if (error) console.warn('[RateAnything] terms', error); // asked again next time
    });
  };
  const both = CHANGE.docs.length > 1;
  const title = both ? 'Our terms and privacy policy changed' : `Our ${CHANGE.docs[0] === 'terms' ? 'terms' : 'privacy policy'} changed`;
  return (
    // neither Escape nor a click beside it counts as having read it
    <Modal label={title} width={reading ? 760 : 500} onClose={() => {}}>
      {reading ? (
        <div tabIndex={0} role="document" aria-label="Full text" className="max-h-[60vh] overflow-y-auto pr-3 scrollbar-thin">
          <LegalDoc which={reading} onLink={to => (to === 'data' ? (done(), navigate('/settings/data')) : setReading(to))} />
        </div>
      ) : (
        <>
          <div>
            <h2 className="text-[26px] font-bold leading-[1.15] tracking-[-0.02em] text-balance">{title}</h2>
            <span className="mt-1.5 block text-[15px] text-ink/62">From {CHANGE.from}</span>
          </div>
          {CHANGE.points.length === 1 ? <p className="text-[16px] leading-[1.5] text-ink/86">{CHANGE.points[0]}</p> : (
            <ul className="grid list-disc gap-2.5 pl-5 text-[16px] leading-[1.5] text-ink/86">{CHANGE.points.map(p => <li key={p}>{p}</li>)}</ul>
          )}
        </>
      )}
      <div className="mt-1.5 flex items-center justify-between gap-4">
        <span className="flex flex-wrap gap-x-5">
          {reading ? <button type="button" onClick={() => setReading(null)} className={LINK}>Back to the short version</button>
            : CHANGE.docs.map(d => <button key={d} type="button" onClick={() => setReading(d)} className={LINK}>Read the full {d === 'terms' ? 'terms' : 'policy'}</button>)}
        </span>
        <button ref={go} type="button" onClick={done} className={CORAL}>Continue</button>
      </div>
    </Modal>
  );
}
const LINK = 'min-h-10 cursor-pointer text-[15px] font-bold underline underline-offset-4';
