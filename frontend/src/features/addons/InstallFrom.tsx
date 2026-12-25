import { useState } from 'react';
import { errText } from '@/features/library/api';
import { CORAL, EDGE } from '@/features/media/parts';
import { reaches } from './parts';
import { fromComputer, install } from './registry';
import type { Offer } from './registry';

const FIELD = 'h-10 min-w-0 flex-1 rounded-control border border-ink/20 bg-sunk px-[13px] text-[15px] text-ink outline-none! transition-colors placeholder:text-ink/50 focus:border-coral';

/** For authors: loads the one they are working on from an address on this computer. */
export function InstallFrom({ onDone }: { onDone: (o: Offer) => void }) {
  const [text, setText] = useState('');
  const [offer, setOffer] = useState<Offer | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await work(); } catch (e) { setError(errText(e, 'That didn’t work. Try again.')); }
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-3">
      <form className="flex gap-2.5" onSubmit={e => { e.preventDefault(); void run(async () => { setOffer(null); setOffer(await fromComputer(text)); }); }}>
        <input value={text} maxLength={300} spellCheck={false} aria-label="Address on this computer" placeholder="http://localhost:4173/starter" onChange={e => { setText(e.target.value); setOffer(null); setError(''); }} className={FIELD} />
        <button type="submit" disabled={busy || !text.trim()} className={EDGE}>{busy && !offer ? 'Looking…' : 'Look it up'}</button>
      </form>
      {error && <p role="alert" className="text-[14px] text-coral-soft">{error}</p>}
      {offer && (
        <div className="flex items-center justify-between gap-6 rounded-panel bg-raised px-5 py-4.5">
          <div className="min-w-0 text-body">
            <b className="text-[17px]">{offer.addon.name}</b>
            <p className="mt-0.5 text-ink/82">{offer.addon.about}</p>
            <p className="mt-1.5 text-[14px] text-ink/72 [overflow-wrap:anywhere]">{reaches(offer.addon)}</p>
          </div>
          <button type="button" disabled={busy} onClick={() => void run(async () => { await install(offer); setText(''); setOffer(null); onDone(offer); })} className={CORAL}>
            {busy ? 'Installing…' : 'Install'}
          </button>
        </div>
      )}
    </div>
  );
}
