import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { NotFound, ServerError } from '@/components/errors/pages';
import { errText } from '@/features/library/api';
import { CORAL, EDGE } from '@/features/media/parts';
import type { Addon } from './contract';
import { fetchList, install, refresh } from './registry';
import type { Badge, Offer } from './registry';
import { installed, useStored } from './store';
import type { Installed } from './store';

export const NOT_SAVED = 'Could not save that on this computer. Try again.';

export const BADGE: Record<Badge, [string, string]> = {
  official: ['Official', 'Made by RateAnything'],
  trusted: ['Trusted', 'By an author we know well. Their updates arrive on their own'],
  verified: ['Verified', 'By someone else. We read this version before it was accepted'],
  link: ['Not checked', 'It isn’t on our list. Nobody at RateAnything has looked at it'],
  local: ['Yours', 'Loaded from this computer']
};
const SIGN: Record<Badge, React.ReactNode> = {
  official: <><circle cx="12" cy="12" r="11" fill="currentColor" stroke="none" /><path d="M7.2 12.4l3.3 3.3 6.3-7" stroke="var(--color-ground)" strokeWidth="2.6" /></>,
  trusted: <path d="M1.8 12.8l4.4 4.4L15 7.2M11 16.2l1 1L22 7.2" />,
  verified: <path d="M4.5 12.8l4.9 4.9L19.5 6.8" />,
  link: <><circle cx="12" cy="12" r="10" /><path d="M12 7v6M12 16.8v.1" /></>,
  local: <path d="M4.5 12.8l4.9 4.9L19.5 6.8" />
};
/** A small sign and a word. */
export const BadgeTag = ({ badge, big }: { badge: Badge; big?: boolean }) => (
  <span title={BADGE[badge][1]} className={`whitespace-nowrap ${big ? 'text-[19px] font-extrabold tracking-[-0.01em]' : 'font-bold'} ${badge === 'link' ? 'text-[#ffb4a8]' : 'text-ink'}`}>
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
         className={`inline-block ${big ? 'mr-2.5 size-6 align-[-5px]' : 'mr-1.75 size-[17px] align-[-2.5px]'}`}>{SIGN[badge]}</svg>
    {BADGE[badge][0]}
  </span>
);

export const reaches = (a: Addon) => (a.hosts.length ? `Connects to ${a.hosts.join(', ')}` : 'Works without the internet');

/** The colour an add-on chose, dark enough to read on whatever it chose. */
export const tintOf = (a: Addon) => (a.color ? `color-mix(in oklab, ${a.color} 24%, var(--color-ground))` : undefined);

/** A short message that leaves on its own. */
export type Say = { text: string; undo?: () => void };
export const SAY_MS = 6000;
export function useSaying() {
  const [say, setSay] = useState<Say | null>(null);
  useEffect(() => {
    if (!say) return;
    const t = setTimeout(() => setSay(null), SAY_MS);
    return () => clearTimeout(t);
  }, [say]);
  const fail = useCallback((e: unknown) => {
    console.error('[RateAnything] add-ons', e);
    setSay({ text: errText(e, NOT_SAVED) });
  }, []);
  return { say, setSay, fail };
}

/** Finds the add-on a page is about, and answers for the ones that can't be shown. */
export function WithAddon({ children }: { children: (row: Installed) => React.ReactNode }) {
  const { addon: id = '' } = useParams();
  const { data, failed, retry } = useStored(installed, 'installed');
  const row = data?.find(r => r.addon.id === id);

  useEffect(() => { void refresh().catch(e => console.warn('[RateAnything] add-ons not refreshed', e)); }, []);

  if (failed) return <ServerError onRetry={async () => { retry(); return false; }} />;
  if (!data) return <div aria-busy="true" className="min-h-full bg-ground" />;
  if (row?.off != null) return <Message title={`${row.addon.name} was switched off`} text={`${row.off || 'It broke the rules of the list.'} Your ratings are still here: you can export them from All add-ons.`} />;
  if (row?.on) return children(row);
  return <NotHere key={id} id={id} had={row} />;
}

function Message({ title, text, error, children }: { title: string; text: string; error?: string; children?: React.ReactNode }) {
  const navigate = useNavigate();
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-3 bg-ground px-12 text-center text-ink">
      <h1 className="text-[32px] font-bold tracking-[-0.02em]">{title}</h1>
      <p className="max-w-[60ch] text-lead text-ink/72">{text}</p>
      {error && <p role="alert" className="text-body text-coral-soft">{error}</p>}
      <div className="mt-3 flex gap-2.5">
        <button type="button" onClick={() => navigate('/addons')} className={EDGE}>All add-ons</button>
        {children}
      </div>
    </div>
  );
}

function NotHere({ id, had }: { id: string; had?: Installed }) {
  // one that was installed before knows where it came from, list or no list
  const [offer, setOffer] = useState<Offer | null | undefined>(had);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (had) return;
    let live = true;
    fetchList().then(
      l => { if (live) setOffer(l.offers.find(o => o.addon.id === id) ?? null); },
      () => { if (live) setOffer(null); }
    );
    return () => { live = false; };
  }, [id, had]);

  if (offer === undefined) return <div aria-busy="true" className="min-h-full bg-ground" />;
  if (!offer) return <NotFound />;
  const go = async () => {
    setBusy(true);
    setError('');
    try { await install(offer); } catch (e) { setError(errText(e, NOT_SAVED)); setBusy(false); }
  };
  return (
    <Message title={`${offer.addon.name} isn’t installed`} text={`${offer.addon.about} ${reaches(offer.addon)}.`} error={error}>
      <button type="button" disabled={busy} onClick={() => void go()} className={CORAL}>{busy ? 'Installing…' : 'Install'}</button>
    </Message>
  );
}
