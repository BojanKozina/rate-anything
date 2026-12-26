import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { HugeiconsIcon } from '@hugeicons/react';
import { HiddenRail } from '@/components/HiddenRail';
import { Skeleton } from '@/components/Skeleton';
import { Spinner } from '@/components/controls';
import { ServerError } from '@/components/errors/pages';
import { errText } from '@/features/library/api';
import { CORAL, EDGE } from '@/features/media/parts';
import { Toast } from '@/features/notifications/parts';
import { download } from '@/features/settings/api';
import { getPreviousRoute } from '@/lib/lastRoute';
import { Backdrop } from './Backdrop';
import { backupOn, declineBackup, setBackup } from './backup';
import { NOTHING, fromFile, isTyped, toFile } from './contract';
import type { Addon, Hit, Item } from './contract';
import { Foil } from './Foil';
import { inRoom, one, roomsOf, topOf, totalOf, under } from './home';
import { ICON } from './icons';
import { BadgeTag, SAY_MS, WithAddon, useSaying } from './parts';
import { Picture } from './pictures';
import { fromComputer, install } from './registry';
import { Stats } from './Stats';
import { Browse, Rated, Room, Tile, roomShade } from './Room';
import { openTitle, searchAddon, trouble } from './runner';
import { catchUp, dropItem, findPictures, importItems, itemsOf, saveItems, sync, useStored } from './store';
import type { Installed } from './store';
import TypedDialog from './TypedDialog';

/** Every width that depends on the shape of the pictures: in a row, beside words, at the top, among the favourites. */
const SIZES: Record<Addon['shape'], string> = {
  portrait: '[--w:126px] [--two:126px] [--lead:117px] [--fav:78px] min-[1101px]:[--w:152px] min-[1101px]:[--two:152px] min-[1101px]:[--lead:162px] min-[1101px]:[--fav:112px]',
  square: '[--w:158px] [--two:158px] [--lead:170px] [--fav:92px] min-[1101px]:[--w:210px] min-[1101px]:[--two:210px] min-[1101px]:[--lead:236px] min-[1101px]:[--fav:132px]',
  wide: '[--w:216px] [--two:180px] [--lead:225px] [--fav:112px] min-[1101px]:[--w:290px] min-[1101px]:[--two:250px] min-[1101px]:[--lead:354px] min-[1101px]:[--fav:190px]'
};
const GRID: Record<Addon['shape'], string> = {
  portrait: 'grid grid-cols-6 gap-x-(--gap) gap-y-7.5 min-[1101px]:grid-cols-7',
  square: 'grid grid-cols-5 gap-x-(--gap) gap-y-7.5 min-[1101px]:grid-cols-6',
  wide: 'grid grid-cols-3 gap-x-(--gap) gap-y-7.5 min-[1101px]:grid-cols-4'
};
const QUIET = 'h-8 cursor-pointer rounded-control px-2.5 text-[14px] font-semibold text-ink/80 transition-colors hover:bg-ink/10 hover:text-ink disabled:cursor-not-allowed disabled:opacity-45';
const BAND = 'px-(--x) py-6 last:grow min-[1101px]:py-7';
const PAGE = 60;
/** Enough saved to be sorry about losing. */
const OFFER_AT = 3;

/** What was in the search box at each step of the way, so Back from a title returns to those results. */
const asked = new Map<string, string>();

/** One page draws every add-on: its file says what is on it. */
export default function AddonPage() {
  return <WithAddon>{row => <Shelf key={row.addon.id} row={row} />}</WithAddon>;
}

function Shelf({ row }: { row: Installed }) {
  const { addon } = row;
  const navigate = useNavigate();
  const { data: items, failed, retry } = useStored(() => itemsOf(row), addon.id);
  const { key, state } = useLocation() as { key: string; state: { find?: string } | null };
  const [q, setQ] = useState(() => asked.get(key) ?? state?.find ?? '');
  useEffect(() => { asked.set(key, q); }, [key, q]);
  const [filter, setFilter] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const [typing, setTyping] = useState<string | null>(null);
  const [offer, setOffer] = useState(false);
  const [behind, setBehind] = useState('');
  const { say, setSay, fail } = useSaying();
  const file = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState<string[]>([]);
  const box = useRef<HTMLInputElement>(null);
  const search = addon.hosts.length > 0;
  const found = useSearch(row, search ? q : '');
  const enough = (items?.filter(i => !isTyped(i.id)).length ?? 0) >= OFFER_AT;

  const even = async () => {
    setBehind('');
    try {
      const left = await sync(row);
      if (left) setBehind(`${left} ${left === 1 ? 'title' : 'titles'} from your backup couldn’t be loaded yet.`);
    } catch (e) {
      console.error('[RateAnything] add-on backup', e);
      setBehind('Your backup can’t be reached right now. New ratings are saved here and go up later.');
    }
  };
  // on opening the page only: every save mirrors itself
  useEffect(() => { void even().then(() => catchUp(row)).catch(e => console.warn('[RateAnything] friends see an older shelf', e)).then(() => findPictures(row)).catch(e => console.warn('[RateAnything] pictures', e)); }, [addon.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (enough) void backupOn().then(on => setOffer(on === null)).catch(() => {});
  }, [enough]);

  if (failed) return <ServerError onRetry={async () => { retry(); return false; }} />;

  const needle = q.trim().toLowerCase();
  const shelf = items ?? [];
  // while its website is down, the box looks through the shelf instead
  const results = search && needle.length > 1 && !found.down;
  const finding = needle !== '' && (!search || !!found.down);
  const lead = finding ? null : shelf[0] ?? null;
  const favs = shelf.filter(i => i.fav);
  const others = favs.filter(i => i !== lead).slice(0, addon.shape === 'wide' ? 2 : 3);
  const rooms = roomsOf(addon, shelf, lead);
  const top = topOf(addon, shelf);
  const total = totalOf(addon, shelf);
  const list = shelf.filter(i =>
    (filter === 'all' || (filter === 'fav' ? i.fav : inRoom(i, filter))) && (!finding || `${i.title} ${under(i)}`.toLowerCase().includes(needle)));
  const pick = (key: string) => { setFilter(key); setShown(PAGE); };
  const clear = () => { setQ(''); setShown(PAGE); };
  const open = (h: Hit) => {
    const { id, title, subtitle, picture } = h;
    navigate(`/addons/${addon.id}/t/${encodeURIComponent(id)}`, { state: { hit: { id, title, subtitle, picture } } });
  };
  const add = async (h: Hit) => {
    setAdding(a => [...a, h.id]);
    try {
      // a result is only a name and a picture; without its page the details would be missing until it is opened
      const page = await openTitle(row, h.id).catch(e => { console.warn('[RateAnything] added without its details', h.id, e); return null; });
      const { title, subtitle, picture, url, facts } = page ?? { ...h, url: null, facts: [] };
      if (!(await itemsOf(row)).some(i => i.id === h.id)) {
        await saveItems(addon.id, [{ id: h.id, title, subtitle, picture, url, facts, ...NOTHING, status: 0, at: Date.now(), added: Date.now() }]);
        setSay({ text: `Added to ${addon.statuses[0]}`, undo: () => { setSay(null); void dropItem(addon.id, h.id).catch(fail); } });
      }
    } catch (e) { fail(e); }
    setAdding(a => a.filter(id => id !== h.id));
  };
  const take = async (picked: File | undefined) => {
    if (!picked) return;
    try {
      const { items: theirs, skipped } = fromFile(await picked.text(), addon);
      const n = await importItems(row, theirs);
      setSay({ text: `${n} brought in${theirs.length > n ? `, ${theirs.length - n} already here` : ''}${skipped ? `, ${skipped} could not be read` : ''}` });
    } catch (e) { fail(e); }
  };
  const answer = async (yes: boolean) => {
    setOffer(false);
    try {
      if (!yes) return await declineBackup();
      await setBackup(true);
      await even();
      setSay({ text: 'Backup is on. You can turn it off in Settings, Add-ons.' });
    } catch (e) { setOffer(true); fail(e); }
  };

  const group = addon.groups.find(g => g.find === (found.query ?? q.trim()));
  const z = addon.name.length > 17 ? 0.8 : 1;
  const holder = search && !found.down ? `Search ${addon.word ? `for ${one(addon)}` : addon.name}` : 'Find on your shelf';
  // they stay until each one is on the shelf
  const starters = items ? addon.starters.filter(t => !shelf.some(i => i.title.toLowerCase().includes(t.toLowerCase()))) : [];
  const tries = starters.length > 0 ? (
    <div>
      <h2 className="text-[22px] font-bold leading-[1.1] tracking-[-0.02em] min-[1101px]:text-[28px]">Try one of these</h2>
      <div className="mt-2 flex flex-wrap gap-x-8.5 gap-y-1 min-[1101px]:mt-3">
        {starters.map(t => (
          <button key={t} type="button" aria-label={`${search ? 'Search for' : 'Add'} ${t}`} onClick={() => (search ? setQ(t) : setTyping(t))}
                  className="min-h-11 cursor-pointer text-left text-[22px] font-bold leading-[1.2] tracking-[-0.02em] decoration-2 underline-offset-6 hover:underline min-[1101px]:text-[28px]">{t}</button>
        ))}
      </div>
    </div>
  ) : null;
  const icon = <span aria-hidden className="mr-10 shrink-0 text-ink/62 *:size-[150px] min-[1101px]:*:size-[210px]"><HugeiconsIcon icon={ICON[addon.icon]} strokeWidth={0.8} /></span>;
  const tabs: [string, string, number][] = [
    ['all', 'All', shelf.length],
    ...rooms.map(r => [r.key, r.name, r.all] as [string, string, number]),
    ['fav', 'Favourites', favs.length]
  ];

  return (
    <div className={`relative isolate flex min-h-full flex-col bg-ground text-ink *:shrink-0 [--gap:18px] [--x:44px] min-[1101px]:[--gap:24px] min-[1101px]:[--x:max(64px,calc((100vw-1500px)/2))] ${SIZES[addon.shape]}`}>
      <Backdrop addon={addon} />
      {/* opened from a row of a title's page it goes back there */}
      <HiddenRail label={state?.find && getPreviousRoute() ? 'Back' : 'Back to Add-ons'} onBack={() => (state?.find && getPreviousRoute() ? navigate(-1) : navigate('/addons'))} />

      <header className="px-(--x) pb-4.5 pt-4 min-[1101px]:pb-6.5 min-[1101px]:pt-6">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,440px)] items-start gap-6 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(0,560px)] min-[1101px]:gap-10">
          <div>
            <h1 style={{ '--z': z } as React.CSSProperties} className="pb-1 text-[calc(44px*var(--z))] font-extrabold leading-none tracking-[-0.03em] [overflow-wrap:break-word] min-[1101px]:text-[calc(64px*var(--z))]">{addon.name}</h1>
            <p className="mt-3 text-pretty text-body leading-[1.5] text-ink/85 min-[1101px]:text-[17px]">
              <span className="mr-2.5 inline-block align-[1px]"><BadgeTag badge={row.badge} /></span>{addon.about}
            </p>
          </div>
          <div className="min-w-0">
            <div className="-mx-2.5 mb-3 flex justify-end gap-1">
              {row.badge === 'local' && <button type="button" onClick={() => void fromComputer(row.base).then(install).then(() => setSay({ text: 'Loaded again' }), fail)} className={QUIET}>Reload</button>}
              <button type="button" onClick={() => navigate(`/addons/${addon.id}/about`)} className={QUIET}>About</button>
              <button type="button" onClick={() => file.current?.click()} className={QUIET}>Import</button>
              <button type="button" disabled={!shelf.length} onClick={() => download(`rateanything-${addon.id}.json`, toFile(addon, shelf), 'application/json')} className={QUIET}>Export</button>
              <input ref={file} type="file" accept=".json,application/json" hidden aria-label="File to import"
                     onChange={e => { void take(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
            <form className="flex gap-2 min-[1101px]:gap-2.5" onSubmit={e => { e.preventDefault(); if (needle) found.now(); else box.current?.focus(); }}>
              <label className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-control border border-ink/20 bg-sunk px-3.5 text-ink/72 focus-within:border-coral min-[1101px]:h-12">
                <svg aria-hidden width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className="shrink-0"><circle cx="8.5" cy="8.5" r="6" /><path d="M13 13l5 5" /></svg>
                <input ref={box} value={q} maxLength={100} aria-label={holder} placeholder={holder}
                       onChange={e => { setQ(e.target.value); setShown(PAGE); }}
                       onKeyDown={e => { if (e.key === 'Escape' && q) { e.stopPropagation(); clear(); } }}
                       className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none! placeholder:text-ink/60" />
                {found.busy && <Spinner label="Searching" />}
                {q && <button type="button" onClick={() => { clear(); box.current?.focus(); }} className={`${QUIET} -mr-2`}>Clear</button>}
              </label>
              {search && !found.down && <button type="submit" className={`${CORAL} h-11! min-[1101px]:h-12!`}>Search</button>}
              {addon.manual && (
                <button type="button" onClick={() => setTyping(q.trim())} className={`${search ? EDGE : CORAL} h-11! max-[1100px]:px-3! min-[1101px]:h-12!`}>
                  {search ? 'Type one in' : `Add ${one(addon)}`}
                </button>
              )}
            </form>
            {found.down && (
              <p role="status" className="mt-3 text-body text-ink/90">
                <b className="text-coral-soft">{found.down}</b> {shelf.length > 0 && 'Your shelf still works, and you can search it here. '}
                <button type="button" onClick={found.now} className="cursor-pointer font-bold underline underline-offset-4">Try again</button>
              </p>
            )}
          </div>
        </div>

        {!results && lead && (
          <div className={`mt-4.5 grid items-center gap-7 min-[1101px]:mt-7 min-[1101px]:gap-12 grid-cols-[minmax(0,1fr)_auto]`}>
            <div className="grid min-w-0 grid-cols-[var(--lead)_minmax(0,1fr)] items-center gap-5.5 min-[1101px]:gap-8">
              <button type="button" onClick={() => open(lead)} aria-label={`Open ${lead.title}`} className="cursor-pointer text-left">
                <Foil addon={addon} picture={lead.picture} shine={lead.version?.shine}><Picture addon={addon} src={lead.picture} name={lead.title} big /></Foil>
              </button>
              <div className="min-w-0">
                <h2 className="line-clamp-2 pb-0.5 text-[28px] font-extrabold leading-[1.04] tracking-[-0.025em] [overflow-wrap:anywhere] min-[1101px]:text-[44px]">{lead.title}</h2>
                <p className="mt-2 text-body text-ink/85">
                  Where you left off.{' '}
                  {[lead.status !== null && addon.statuses[lead.status], lead.day && new Date(`${lead.day}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(!lead.day.startsWith(String(new Date().getFullYear())) && { year: 'numeric' }) })].filter(Boolean).join(', ')}
                </p>
                {lead.note && <p className="mt-2 line-clamp-3 max-w-[26em] text-pretty text-[16px] leading-[1.4] [overflow-wrap:anywhere] min-[1101px]:mt-3 min-[1101px]:text-[20px]">{lead.note}</p>}
                <Rated item={lead} className="mt-2.5 min-[1101px]:mt-3.5" />
              </div>
            </div>
            {others.length > 1 ? (
              <section aria-label="Your favourites">
                <h2 className="text-[16px] font-bold leading-[1.2] min-[1101px]:text-[18px]">Your favourites</h2>
                <div className="mt-2.5 flex items-start gap-3 min-[1101px]:mt-3.5 min-[1101px]:gap-4">
                  {others.map(i => (
                    <button key={i.id} type="button" onClick={() => open(i)} className="group w-(--fav) cursor-pointer text-left">
                      <span className="block transition-transform duration-200 motion-safe:group-hover:-translate-y-1"><Foil addon={addon} picture={i.picture} shine={i.version?.shine}><Picture addon={addon} src={i.picture} name={i.title} /></Foil></span>
                      <b className="mt-2 line-clamp-2 text-[14px] font-semibold leading-[1.25] [overflow-wrap:anywhere]">{i.title}</b>
                    </button>
                  ))}
                </div>
              </section>
            ) : icon}
          </div>
        )}
        {!results && lead && tries && <div className="mt-5 min-[1101px]:mt-8">{tries}</div>}
        {!results && items && !shelf.length && (
          <div className="mt-5 flex items-center justify-between gap-10">
            {tries ?? (
              <div>
                <h2 className="text-[22px] font-bold leading-[1.1] tracking-[-0.02em] min-[1101px]:text-[28px]">Your shelf is empty</h2>
                <p className="mt-2 text-body text-ink/85 min-[1101px]:text-[17px]">Each room below fills up as you go.</p>
              </div>
            )}
            {icon}
          </div>
        )}
      </header>

      {offer && (
        <section aria-label="Backup" className="flex items-center justify-between gap-6 bg-raised px-(--x) py-5">
          <p className="max-w-[72ch] text-body text-ink/82">
            <b className="text-ink">Keep a backup of your add-on ratings?</b> They live only on this computer. The backup saves which title it was, your stars, status, date and heart to your account. Notes, which version you own and titles you typed in stay here.
          </p>
          <span className="flex shrink-0 gap-2.5">
            <button type="button" onClick={() => void answer(false)} className={EDGE}>No thanks</button>
            <button type="button" onClick={() => void answer(true)} className={CORAL}>Turn on backup</button>
          </span>
        </section>
      )}
      {behind && (
        <p role="status" className="flex items-center gap-4 bg-raised px-(--x) py-4 text-body text-ink/82">
          {behind}
          <button type="button" onClick={() => void even()} className="cursor-pointer font-bold underline underline-offset-4">Try again</button>
        </p>
      )}

      {results ? (
        <section aria-label="Search results" aria-busy={found.busy} style={roomShade(0)} className={BAND}>
          <h2 className="mb-5.5 text-[22px] font-bold leading-[1.1] tracking-[-0.02em] min-[1101px]:text-[28px]">{group?.name ?? `Results for “${(found.query ?? q.trim()).slice(0, 40)}”`}</h2>
          {!found.hits ? <Waiting shape={addon.shape} /> : found.hits.length ? (
            <ul className={GRID[addon.shape]}>
              {found.hits.slice(0, shown).map(h => {
                const own = shelf.find(i => i.id === h.id);
                return (
                  <li key={h.id} className="min-w-0">
                    <button type="button" onClick={() => open(h)} title={h.title} className="group block w-full cursor-pointer text-left">
                      <Picture addon={addon} src={h.picture} name={h.title} className="transition-transform duration-200 motion-safe:group-hover:-translate-y-1" />
                      <b className="mt-2.5 block truncate text-body leading-[1.3]">{h.title}</b>
                      {h.subtitle && <span className="block truncate text-meta text-ink/72">{h.subtitle}</span>}
                    </button>
                    {own ? <span className="mt-2 block text-[14px] font-semibold leading-8 text-ink/72">{own.status === null ? 'On your shelf' : addon.statuses[own.status]}</span>
                      : addon.statuses.length > 0 && (
                        <button type="button" disabled={!items || adding.includes(h.id)} aria-label={`Add ${h.title}`} onClick={() => void add(h)} className={`${EDGE} mt-2 h-8! px-3!`}>
                          {adding.includes(h.id) ? 'Adding…' : 'Add'}
                        </button>
                      )}
                  </li>
                );
              })}
              {found.hits.length > shown && <li className="col-span-full text-center"><button type="button" onClick={() => setShown(n => n + PAGE)} className={`${EDGE} mt-3`}>Show more</button></li>}
            </ul>
          ) : (
            <p className="text-[17px] text-ink/72">
              <b className="block text-[22px] tracking-[-0.015em] text-ink">Nothing found</b>
              Check the spelling, or try a shorter name.{addon.manual ? ' You can also type it in yourself.' : ''}
            </p>
          )}
        </section>
      ) : !items ? (
        <div style={roomShade(0)} className={BAND}><Waiting shape={addon.shape} /></div>
      ) : (
        <>
          {!finding && addon.groups.length > 0 && <Browse addon={addon} onPick={g => { setQ(g.find); setShown(PAGE); }} />}
          {shelf.length > 0 && (
            <div className="sticky top-0 z-20 flex h-13 items-center justify-between gap-7.5 bg-ground/85 px-(--x) backdrop-blur-lg">
              <div role="group" aria-label="Show" className="flex min-w-0 gap-5 overflow-x-auto [scrollbar-width:none]! min-[1101px]:gap-6.5">
                {tabs.map(([key, name, n]) => (
                  <button key={key} type="button" aria-pressed={filter === key} onClick={() => pick(key)}
                          className="flex h-13 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap border-y-3 border-transparent text-body text-ink/72 -outline-offset-2! transition-colors hover:text-ink aria-pressed:border-b-coral aria-pressed:text-ink">
                    <b>{name}</b>{n}
                  </button>
                ))}
                <button type="button" onClick={() => { flushSync(() => { clear(); pick('all'); }); document.getElementById('addon-stats')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }}
                        className="h-13 shrink-0 cursor-pointer whitespace-nowrap text-body font-bold text-ink/72 -outline-offset-2! hover:text-ink">Stats</button>
              </div>
              {(top.length > 0 || total) && (
                <p className="flex min-w-0 gap-4 overflow-hidden whitespace-nowrap text-[14px] text-ink/72 max-[1100px]:hidden">
                  {total && <span className="mr-3" title={`${addon.total!.fact} prices of everything under ${addon.total!.status}, as they were when you saved each one`}>{addon.total!.word} <b className="font-semibold text-ink">{total}</b></span>}
                  {top.length > 0 && addon.countBy}
                  {top.map(([v, n]) => <span key={v}><b className="inline-block max-w-40 truncate align-bottom font-semibold text-ink">{v}</b> {n}</span>)}
                </p>
              )}
            </div>
          )}
          {filter === 'all' && !finding ? <>{rooms.map((r, i) => (
            <Room key={r.key} addon={addon} room={r} at={i} empty={!shelf.length} onOpen={open} onAll={() => pick(r.key)} />
          ))}{shelf.length > 0 && <Stats addon={addon} shelf={shelf} at={rooms.length} />}</> : (
            <section aria-label="Your shelf" style={roomShade(0)} className={BAND}>
              {list.length ? (
                <ul className={GRID[addon.shape]}>
                  {list.slice(0, shown).map(i => <li key={i.id} className="min-w-0"><Tile addon={addon} item={i} onOpen={open} /></li>)}
                </ul>
              ) : (
                <p className="text-[22px] font-bold tracking-[-0.015em]">
                  {finding ? `Nothing on your shelf called “${q.trim().slice(0, 40)}”` : filter === 'fav' ? 'No favourites yet' : 'Nothing here yet'}
                </p>
              )}
              {list.length > shown && <button type="button" onClick={() => setShown(n => n + PAGE)} className={`${EDGE} mx-auto mt-9 block`}>Show more</button>}
            </section>
          )}
        </>
      )}

      {typing !== null && (
        <TypedDialog addon={addon} start={typing} onClose={() => setTyping(null)} onSave={async (title, facts, status) => {
          // a plain random id: crypto.randomUUID is missing where the page is not a secure one
          const item: Item = { id: `own:${Date.now()}-${Math.random().toString(36).slice(2, 10)}`, title, subtitle: '', picture: null, url: null, facts, ...NOTHING, status, at: Date.now(), added: Date.now() };
          await saveItems(addon.id, [item]);
          setTyping(null);
          clear();
          setSay({ text: status === null ? 'Added to your shelf' : `Added to ${addon.statuses[status]}` });
        }} />
      )}
      {say && <Toast text={say.text} onUndo={say.undo} ms={SAY_MS} onClose={() => setSay(null)} />}
    </div>
  );
}

/** Asks the add-on once the typing stops, or right away through `now`. */
export function useSearch(row: Installed, text: string, wait = 500) {
  const { addon, code } = row;
  const query = text.trim();
  const on = query.length > 1;
  const [got, setGot] = useState<{ query: string; hits?: Hit[]; error?: string } | null>(null);
  /** What was asked for without the wait, and how often. */
  const [rush, setRush] = useState({ query: '', n: 0 });
  useEffect(() => {
    if (!on) return;
    let live = true;
    const t = setTimeout(() => {
      searchAddon({ addon, code }, query).then(
        hits => { if (live) setGot({ query, hits }); },
        e => { if (live) setGot({ query, error: errText(new Error(trouble(e, addon)), '') }); }
      );
    }, rush.query === query ? 0 : wait);
    return () => { live = false; clearTimeout(t); };
    // by what the add-on is, not by which copy of it was read last
  }, [addon.id, code, query, on, wait, rush]); // eslint-disable-line react-hooks/exhaustive-deps
  const error = on && got?.query === query ? got.error ?? '' : '';
  return {
    // the last answer stays up while the next one loads
    hits: on ? got?.hits ?? null : null,
    /** What `hits` answers. */
    query: on && got?.hits ? got.query : null,
    error,
    /** The last thing that went wrong, until something works again. */
    down: on ? got?.error ?? '' : '',
    busy: on && got?.query !== query,
    now: () => {
      if (!on || (!error && (got?.query === query || rush.query === query))) return;
      if (error) setGot({ query: '', error });
      setRush(r => ({ query, n: r.n + 1 }));
    }
  };
}

const Waiting = ({ shape }: { shape: Addon['shape'] }) => (
  <div aria-busy="true" aria-label="Loading" className={GRID[shape]}>
    {Array.from({ length: shape === 'wide' ? 4 : 6 }, (_, i) => (
      <Skeleton key={i} delay={i * 0.04} className={`w-full ${shape === 'wide' ? 'aspect-3/2' : shape === 'square' ? 'aspect-square' : 'aspect-[11/16]'}`} />
    ))}
  </div>
);
