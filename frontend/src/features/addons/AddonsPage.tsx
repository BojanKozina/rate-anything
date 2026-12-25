import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { HugeiconsIcon } from '@hugeicons/react';
import { HiddenRail } from '@/components/HiddenRail';
import { ServerError } from '@/components/errors/pages';
import { errText } from '@/features/library/api';
import { CORAL, EDGE } from '@/features/media/parts';
import { Toast } from '@/features/notifications/parts';
import { Modal, TITLE } from '@/features/profile/safetyUi';
import { download } from '@/features/settings/api';
import { getPreviousRoute } from '@/lib/lastRoute';
import { toFile } from './contract';
import type { Addon } from './contract';
import { shade } from './home';
import { ICON } from './icons';
import { InstallFrom } from './InstallFrom';
import { BadgeTag, reaches, useSaying } from './parts';
import { Picture } from './pictures';
import { MAKE_ONE, fetchList, install, refresh } from './registry';
import type { Offer } from './registry';
import { dropAll, installed, itemsOf, uninstall, useStored } from './store';

/** How many pictures fit beside its name, by their shape. */
const SHOWN: Record<Addon['shape'], number> = { portrait: 5, square: 4, wide: 3 };
const LINK = 'cursor-pointer text-[14px] font-bold text-ink/80 transition-colors hover:text-ink';

/** Every add-on there is, and which ones this account has here. */
export default function AddonsPage() {
  const navigate = useNavigate();
  const [offered, setOffered] = useState<Offer[] | null>(null);
  const [listError, setListError] = useState('');
  const [round, setRound] = useState(0);
  const { say, setSay, fail } = useSaying();
  /** The one whose ratings are about to be deleted, and the one being installed. */
  const [asking, setAsking] = useState('');
  const [busy, setBusy] = useState('');
  const [removing, setRemoving] = useState<{ o: Offer; count: number } | null>(null);
  const { data: mine, failed, retry } = useStored(async () => {
    const rows = await installed();
    return Promise.all(rows.map(async r => {
      const items = await itemsOf(r);
      return { ...r, count: items.length, pictures: items.flatMap(i => i.picture ?? []) };
    }));
  }, 'installed');

  useEffect(() => {
    let live = true;
    setListError('');
    fetchList().then(async l => {
      if (live) setOffered(l.offers);
      await refresh();
    }).catch(e => {
      console.error('[RateAnything] add-ons', e);
      if (live) { setListError(errText(e, 'The list of add-ons can’t be read right now.')); setOffered(o => o ?? []); }
    });
    return () => { live = false; };
  }, [round]);

  if (failed) return <ServerError onRetry={async () => { retry(); return false; }} />;

  // one that isn't on the list still shows for whoever has it, or its ratings could not be reached
  const list: Offer[] = [...(offered ?? []), ...(mine ?? []).filter(m => (m.on || m.count > 0) && !offered?.some(o => o.addon.id === m.addon.id))];
  const add = async (o: Offer) => {
    setBusy(o.addon.id);
    try {
      await install(o);
      setSay({ text: `${o.addon.name} is under More in the top bar` });
    } catch (e) { fail(e); }
    setBusy('');
  };

  return (
    <div className="min-h-full bg-ground text-ink">
      <HiddenRail label="Back" onBack={() => {
        // an add-on's Back leads here, so going back into it would be a circle
        const from = getPreviousRoute();
        if (from && !from.startsWith('/addons')) navigate(-1);
        else navigate('/home');
      }} />
      <div className="px-12 pt-6.5 min-[1180px]:px-[max(64px,calc((100vw-1500px)/2))] min-[1180px]:pt-11">
        <div className="flex items-start justify-between gap-6">
          {/* far bigger than the names below, or it reads as one more add-on */}
          <h1 className="-ml-1 text-[80px] font-extrabold leading-[0.95] tracking-[-0.045em] min-[1180px]:text-[128px]">Add-ons</h1>
          <button type="button" onClick={() => navigate('/settings/addons')} className={`${EDGE} mt-3 shrink-0`}>Add-on settings</button>
        </div>
        <p className="mb-9 mt-5 max-w-[62ch] text-lead text-ink/72">
          More things to rate, made by other people. What you rate there is only for you: friends don’t see it and Discover doesn’t use it.
        </p>

        {listError && (
          <p role="alert" className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-body text-coral-soft">
            The list of add-ons can’t be shown. {listError}
            <button type="button" onClick={() => setRound(r => r + 1)} className="cursor-pointer font-bold text-ink underline underline-offset-4">Try again</button>
          </p>
        )}
        {!offered && !list.length && <p role="status" className="border-t border-ink/10 py-6 text-body text-ink/72">Loading the list…</p>}
      </div>
      <ul>
        {list.map(o => {
          const { addon: a, badge } = o;
          const has = mine?.find(m => m.addon.id === a.id);
          const count = has?.count ?? 0;
          const ratings = `${count} saved ${count === 1 ? 'title' : 'titles'}`;
          const opens = !!has?.on && has.off == null;
          const pictures = [...new Set([...(has?.pictures ?? []), ...a.groups.flatMap(g => g.picture ?? [])])].slice(0, SHOWN[a.shape]);
          return (
            <li key={a.id} style={{ background: `rgb(${shade(a.color).join(' ')})` }}
                className="relative grid min-h-[236px] grid-cols-[minmax(0,1fr)_minmax(0,46%)] items-stretch overflow-hidden min-[1180px]:min-h-[290px]">
              <div className="flex min-w-0 flex-col items-start justify-center py-7 pl-12 pr-8 min-[1180px]:pl-[max(64px,calc((100vw-1500px)/2))]">
                <h2 className="text-[34px] font-extrabold leading-[1.02] tracking-[-0.03em] [overflow-wrap:break-word] min-[1180px]:text-[48px]">
                  {opens ? <button type="button" onClick={() => navigate(`/addons/${a.id}`)} className="cursor-pointer text-left decoration-3 underline-offset-6 hover:underline">{a.name}</button> : a.name}
                </h2>
                <p className="mt-2.5 max-w-[52ch] text-pretty text-body leading-[1.5] text-ink/85 min-[1180px]:text-[17px]"><span className="mr-2.5 inline-block align-[1px]"><BadgeTag badge={badge} /></span>{a.about}</p>
                {has?.off != null && <p className="mt-1.5 text-[14px] font-bold text-coral-soft">Switched off: {has.off || 'it broke the rules of the list.'}</p>}
                <div className="mt-4.5 flex gap-2.5">
                  {has?.on ? (
                    <>
                      {opens && <button type="button" aria-label={`Open ${a.name}`} onClick={() => navigate(`/addons/${a.id}`)} className={CORAL}>Open</button>}
                      <button type="button" aria-label={`Remove ${a.name}`} onClick={() => setRemoving({ o, count })} className={EDGE}>Remove</button>
                    </>
                  ) : has?.off == null && (
                    <button type="button" disabled={!mine || !!busy} aria-label={`Install ${a.name}`} onClick={() => void add(o)} className={CORAL}>{busy === a.id ? 'Installing…' : 'Install'}</button>
                  )}
                </div>
                <p className="mt-4 text-[14px] text-ink/72 [overflow-wrap:anywhere]">{reaches(a)}</p>
                {has && count > 0 && (
                  <p className="mt-1 flex min-h-6 flex-wrap items-center gap-x-4 text-[14px] text-ink/72">
                    {asking === a.id ? (
                      <>
                        <span role="alert">Delete {ratings} for good, also from your backup?</span>
                        <button type="button" autoFocus onClick={() => setAsking('')} className={LINK}>Keep them</button>
                        <button type="button" onClick={() => { setAsking(''); void dropAll(a.id).then(() => setSay({ text: `${a.name}: ${ratings} deleted` }), fail); }} className={`${LINK} text-coral-soft! hover:underline`}>
                          Delete
                        </button>
                      </>
                    ) : (
                      <>
                        <span>{ratings}</span>
                        <button type="button" aria-label={`Export ${ratings} from ${a.name}`} className={LINK}
                                onClick={() => void itemsOf(has).then(i => download(`rateanything-${a.id}.json`, toFile(has.addon, i), 'application/json')).catch(fail)}>Export</button>
                        <button type="button" aria-label={`Delete ${ratings} in ${a.name}`} onClick={() => setAsking(a.id)} className={LINK}>Delete them</button>
                      </>
                    )}
                  </p>
                )}
              </div>
              <div aria-hidden className="relative">
                {pictures.length > 2 ? (
                  // leaning and cut off by the band, like a shelf seen in passing
                  <div className="absolute -inset-y-16 left-0 right-[-8%] flex rotate-6 items-center gap-3.5">
                    {pictures.map((src, i) => (
                      <span key={src} className="min-w-0 flex-1" style={{ translate: `0 ${i % 2 ? 26 : -26}px` }}>
                        <Picture addon={a} src={src} /><Picture addon={a} src={pictures[(i + 2) % pictures.length]} className="mt-3.5" />
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="absolute inset-0 flex items-center justify-center text-ink/45 *:size-[190px]"><HugeiconsIcon icon={ICON[a.icon]} strokeWidth={0.8} /></span>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="max-w-[1100px] px-12 pb-15 pt-9 min-[1180px]:ml-[max(64px,calc((100vw-1500px)/2))] min-[1180px]:px-0">
        <section>
          <h2 className="text-[20px] font-bold tracking-[-0.02em]">Install another one</h2>
          <p className="mb-4 mt-1 text-body text-ink/72">
            For an add-on that isn’t on the list. Paste its GitHub link, or choose its addon.json and addon.js together.{' '}
            <a href={MAKE_ONE} target="_blank" rel="noopener noreferrer" className="font-bold text-ink underline underline-offset-4 hover:text-coral-soft">See how to make your own</a>
          </p>
          <InstallFrom onDone={o => setSay({ text: `${o.addon.name} is under More in the top bar` })} />
        </section>
      </div>
      {removing && (
        <Modal label={`Remove ${removing.o.addon.name}?`} alert width={480} onClose={() => setRemoving(null)}>
          <h2 className={TITLE}>Remove {removing.o.addon.name}?</h2>
          <p className="text-[16px] leading-[1.5] text-ink/78">
            It leaves the More menu and its pages stop opening.
            {removing.count > 0 && ` ${removing.count === 1 ? 'Your saved title is' : `Your ${removing.count} saved titles are`} kept for when you install it again.`}
            {removing.o.badge === 'link' && ' It isn’t on the list, so for that you need its link or its files.'}
          </p>
          <div className="flex justify-end gap-2.5">
            <button type="button" onClick={() => setRemoving(null)} className={EDGE}>Keep it</button>
            <button type="button" className={CORAL} onClick={() => {
              const { o: { addon: a }, count } = removing;
              setRemoving(null);
              void uninstall(a.id).then(() => setSay({ text: count ? `${a.name} removed. Your ratings are kept.` : `${a.name} removed` }), fail);
            }}>Remove</button>
          </div>
        </Modal>
      )}
      {say && <Toast key={say.text} text={say.text} onClose={() => setSay(null)} />}
    </div>
  );
}
