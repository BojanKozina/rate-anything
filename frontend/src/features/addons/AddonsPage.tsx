import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { HiddenRail } from '@/components/HiddenRail';
import { ChevronDown } from '@/components/icons';
import { closeOnFocusOut, useMenu } from '@/components/overlay';
import { ServerError } from '@/components/errors/pages';
import { errText } from '@/features/library/api';
import { CORAL, EDGE } from '@/features/media/parts';
import { Toast } from '@/features/notifications/parts';
import { Modal, TITLE } from '@/features/profile/safetyUi';
import { download } from '@/features/settings/api';
import { getPreviousRoute } from '@/lib/lastRoute';
import { toFile } from './contract';
import { shade } from './home';
import { BIG, InstallAnother, SIDE, glide } from './InstallAnother';
import { BADGE, BadgeTag, reaches, useSaying } from './parts';
import { fetchList, install, refresh, showcaseOf } from './registry';
import type { Offer } from './registry';
import { shares } from './share';
import { dropAll, installed, itemsOf, uninstall, useStored } from './store';
import { Wall } from './Wall';

/** Whose "Not checked" was hidden, on this computer. */
const QUIET = 'ra:addons:quiet';
const readQuiet = (): string[] => {
  try { const v: unknown = JSON.parse(localStorage.getItem(QUIET) ?? '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
};
type Ask = { title: string; text: string; keep: string; act: string; go: () => void };

/** Every add-on there is, and which ones this account has here. */
export default function AddonsPage() {
  const navigate = useNavigate();
  const [offered, setOffered] = useState<Offer[] | null>(null);
  const [listError, setListError] = useState('');
  const [round, setRound] = useState(0);
  const { say, setSay, fail } = useSaying();
  const [asking, setAsking] = useState<Ask | null>(null);
  const [busy, setBusy] = useState('');
  /** Removed during this visit: those stay in the list, to put back. */
  const [gone, setGone] = useState<string[]>([]);
  const [quiet, setQuiet] = useState(readQuiet);
  const { data: shared } = useStored(() => shares(), 'shares');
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

  const hush = (id: string, on: boolean) => {
    const next = [...quiet.filter(q => q !== id), ...(on ? [id] : [])];
    setQuiet(next);
    localStorage.setItem(QUIET, JSON.stringify(next));
  };
  // one that isn't on the list still shows for whoever has it, or its ratings could not be reached
  const list: Offer[] = [...(offered ?? []), ...(mine ?? []).filter(m => (m.on || m.count > 0 || gone.includes(m.addon.id)) && !offered?.some(o => o.addon.id === m.addon.id))];
  const added = (o: Offer) => {
    hush(o.addon.id, false);
    setGone(g => g.filter(id => id !== o.addon.id));
    setSay({ text: `${o.addon.name} is under Add-ons in the top bar` });
  };
  const add = async (o: Offer) => {
    setBusy(o.addon.id);
    try { await install(o); added(o); } catch (e) { fail(e); }
    setBusy('');
  };

  return (
    <div className="min-h-full bg-ground text-ink" style={{ '--x': SIDE } as React.CSSProperties}>
      <HiddenRail label="Back" onBack={() => {
        // an add-on's Back leads here, so going back into it would be a circle
        const from = getPreviousRoute();
        if (from && !from.startsWith('/addons')) navigate(-1);
        else navigate('/home');
      }} />
      <header className="flex items-start justify-between gap-5 px-(--x) pb-8 pt-9 min-[1101px]:gap-8 min-[1101px]:pb-11 min-[1101px]:pt-13">
        <div>
          {/* far bigger than the names below, or it reads as one more add-on */}
          <h1 className="-ml-[3px] text-[clamp(60px,6.4vw,112px)] font-extrabold leading-[0.95] tracking-[-0.045em]">Add-ons</h1>
          <p className="mt-4.5 max-w-[36em] text-[17px] leading-[1.5] text-ink/82">
            More things to rate, made by other people. Only you see what you rate there, unless you let friends see a shelf in Settings. Notes always stay private, and Discover doesn’t use any of it.
          </p>
        </div>
        <div className="flex shrink-0 gap-2.5 pt-2">
          <button type="button" className={`${EDGE} ${BIG}`} onClick={() => {
            glide(document.getElementById('install-another'), 'start');
            document.getElementById('addon-link')?.focus({ preventScroll: true });
          }}>Install another</button>
          <button type="button" onClick={() => navigate('/settings/addons')} className={`${EDGE} ${BIG}`}>Add-on settings</button>
        </div>
      </header>

      {listError && (
        <p role="alert" className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-1 px-(--x) text-body text-coral-soft">
          The list of add-ons can’t be shown. {listError}
          <button type="button" onClick={() => setRound(r => r + 1)} className="cursor-pointer font-bold text-ink underline underline-offset-4">Try again</button>
        </p>
      )}
      {!offered && !list.length && <p role="status" className="px-(--x) py-6 text-body text-ink/72">Loading the list…</p>}

      <ul>
        {list.map(o => {
          const { addon: a, badge } = o;
          const has = mine?.find(m => m.addon.id === a.id);
          const count = has?.count ?? 0;
          const titles = `${count} saved title${count === 1 ? '' : 's'}`;
          const on = !!has?.on;
          const opens = on && has.off == null;
          const removed = !on && gone.includes(a.id);
          const hidden = on && badge === 'link' && quiet.includes(a.id);
          const open = () => navigate(`/addons/${a.id}`);
          // its own choice first, else what is on the shelf and what there is to browse
          const own = showcaseOf(o);
          const pictures = own.length ? own : [...new Set([...(has?.pictures ?? []), ...a.groups.flatMap(g => g.picture ?? [])])];
          const items: Choice[] = [
            ...(has && count ? [
              { label: `Export ${titles}`, go: () => void itemsOf(has).then(i => download(`rateanything-${a.id}.json`, toFile(has.addon, i), 'application/json')).catch(fail) },
              { label: `Delete ${titles}`, go: () => setAsking({
                title: `Delete your ${titles}?`,
                text: `${count === 1 ? 'Its rating, note and dates go too, and you can’t get it back.' : 'Their ratings, notes and dates go too, and you can’t get them back.'}${on ? ` ${a.name} stays installed.` : ''}`,
                keep: count === 1 ? 'Keep it' : 'Keep them', act: 'Delete',
                go: () => void dropAll(a.id).then(() => setSay({ text: `${a.name}: ${titles} deleted` }), fail)
              }) }
            ] : []),
            ...(hidden ? [{ label: 'Show the warning again', go: () => hush(a.id, false) }] : []),
            ...(on ? [{ label: 'Remove this add-on', go: () => setAsking({
              title: `Remove ${a.name}?`,
              text: `It leaves the Add-ons menu and its pages stop opening.${count ? ` Your saved ${count === 1 ? 'title is' : 'titles are'} kept for when you install it again.` : ''}${shared?.has(a.id) ? ' Friends still see your shelf until you turn that off in Settings.' : ''}`,
              keep: 'Keep it', act: 'Remove',
              go: () => {
                hush(a.id, false);
                setGone(g => [...g, a.id]);
                void uninstall(a.id).then(() => setSay({ text: `${a.name} removed` }), fail);
              }
            }) }] : [])
          ];
          return (
            <li key={a.id} aria-label={a.name} style={{ '--row': `rgb(${shade(a.color).join(' ')})` } as React.CSSProperties}
                className="group/row relative flex min-h-[244px] items-center bg-(--row) py-6 has-[[role=menu]]:z-10 min-[1101px]:min-h-[268px]">
              <div className="relative z-2 w-[56vw] pl-(--x) min-[1101px]:w-[50vw]">
                <h2 className="text-[clamp(36px,3.3vw,50px)] font-extrabold leading-[1.05] tracking-[-0.035em] [overflow-wrap:break-word]">{a.name}</h2>
                <p className="mt-2 max-w-[29em] text-pretty text-[16px] leading-[1.45] text-ink/90 min-[1101px]:text-[17px]">{!hidden && <span className="mr-2.5"><BadgeTag badge={badge} /></span>}{a.about}</p>
                {has?.off != null && <p className="mt-1 text-[16px] font-bold text-[#ffb4a8]">Switched off: {has.off || 'it broke the rules of the list.'}</p>}
                {removed && <p role="status" className="mt-1 text-[16px] font-semibold min-[1101px]:text-[17px]">Removed.</p>}
                <div className="mt-5 flex items-center gap-2.5">
                  {opens && <button type="button" aria-label={`Open ${a.name}`} onClick={open} className={`${OPEN} ${BIG}`}>Open</button>}
                  {!on && has?.off == null && <button type="button" autoFocus={removed} disabled={!mine || !!busy} aria-label={`Install ${a.name}`} onClick={() => void add(o)} className={`${OPEN} ${BIG}`}>{busy === a.id ? 'Installing…' : 'Install'}</button>}
                  {items.length > 0 && <Manage name={a.name} items={items}><b className="block text-ink">{BADGE[badge][0]}</b>{BADGE[badge][1]}. {reaches(a)}.</Manage>}
                  {on && badge === 'link' && !hidden && (
                    <button type="button" aria-label={`Hide the warning on ${a.name}`} className={`${EDGE} ${BIG} border-transparent! px-3.5! text-[#ffb4a8] hover:border-[#ffb4a8]/55!`}
                            onClick={e => {
                              // this button goes away, so the keyboard goes on from Manage
                              (e.currentTarget.parentElement?.querySelector('[aria-haspopup]') as HTMLElement | null)?.focus();
                              hush(a.id, true);
                              setSay({ text: 'Warning hidden. Manage still shows it.' });
                            }}>Hide warning</button>
                  )}
                </div>
              </div>
              {!removed && <Wall addon={a} pictures={pictures} onOpen={opens ? open : undefined} />}
            </li>
          );
        })}
      </ul>

      <InstallAnother has={id => !!mine?.some(m => m.on && m.addon.id === id)} onDone={added} />

      <section className="px-(--x) pb-18 pt-14 min-[1101px]:pb-24 min-[1101px]:pt-18">
        <h2 className="text-[36px] font-extrabold leading-[1.1] tracking-[-0.03em]">What the marks mean</h2>
        <dl className="mt-6.5 grid grid-cols-2 gap-x-10 gap-y-7 min-[1101px]:grid-cols-4 min-[1101px]:gap-9">
          {(['official', 'trusted', 'verified', 'link'] as const).map(b => (
            <div key={b}><dt><BadgeTag badge={b} big /></dt><dd className="mt-2 max-w-[19em] text-[16px] leading-[1.5] text-ink/82">{BADGE[b][1]}.</dd></div>
          ))}
        </dl>
      </section>

      {asking && (
        <Modal label={asking.title} alert width={480} onClose={() => setAsking(null)}>
          <h2 className={TITLE}>{asking.title}</h2>
          <p className="text-[16px] leading-[1.5] text-ink/85">{asking.text}</p>
          <div className="flex justify-end gap-2.5">
            <button type="button" onClick={() => setAsking(null)} className={`${EDGE} ${BIG}`}>{asking.keep}</button>
            <button type="button" onClick={() => { asking.go(); setAsking(null); }} className={`${CORAL} ${BIG}`}>{asking.act}</button>
          </div>
        </Modal>
      )}
      {say && <Toast key={say.text} text={say.text} onClose={() => setSay(null)} />}
    </div>
  );
}

/** Coral only in the row that is pointed at or reached with the keyboard. */
const OPEN = `${EDGE} border-ink! bg-ink text-ink-inverse group-hover/row:border-coral! group-hover/row:bg-coral group-has-focus-visible/row:border-coral! group-has-focus-visible/row:bg-coral not-disabled:hover:border-coral-hover! not-disabled:hover:bg-coral-hover`;

type Choice = { label: string; go: () => void };
function Manage({ name, items, children }: { name: string; items: Choice[]; children: React.ReactNode }) {
  const [open, setOpen] = useState<'up' | 'down' | null>(null);
  const { trigger, menu, onKeyDown } = useMenu(!!open, () => setOpen(null));
  return (
    <div className="relative" onBlur={closeOnFocusOut(() => open && setOpen(null))}>
      <button ref={trigger} type="button" aria-haspopup="menu" aria-expanded={!!open} aria-label={`Manage ${name}`} className={`${EDGE} ${BIG} aria-expanded:border-ink!`}
              onClick={e => {
                const { top, bottom } = e.currentTarget.getBoundingClientRect();
                const needs = 125 + items.length * 44;
                setOpen(open ? null : innerHeight - bottom < needs && top - 100 > needs ? 'up' : 'down');
              }}>
        Manage<ChevronDown size={14} className={open ? 'rotate-180' : ''} />
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label={`Manage ${name}`} onKeyDown={onKeyDown}
             className={`absolute left-0 z-50 w-[330px] rounded-panel border border-white/12 bg-overlay p-1.5 shadow-panel motion-safe:animate-[pop_.16s_ease-out] ${open === 'up' ? 'bottom-13' : 'top-13'}`}>
          <p className="border-b border-white/12 px-3.5 pb-3 pt-2.5 text-[15px] leading-[1.5] text-ink/82 [overflow-wrap:anywhere]">{children}</p>
          <div className="pt-1.5">
            {items.map(i => (
              <button key={i.label} type="button" role="menuitem" onClick={() => { trigger.current?.focus(); setOpen(null); i.go(); }}
                      className="block h-11 w-full cursor-pointer rounded-control px-3.5 text-left text-[15px] font-bold hover:bg-white/8 focus-visible:bg-white/8">{i.label}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
