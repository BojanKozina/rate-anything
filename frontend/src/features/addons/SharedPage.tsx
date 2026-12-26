import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { HiddenRail } from '@/components/HiddenRail';
import { Skeleton } from '@/components/Skeleton';
import { Picker } from '@/components/controls';
import { NotFound } from '@/components/errors/pages';
import { Stars } from '@/components/stars';
import { errText, libraryOwner } from '@/features/library/api';
import { Face } from '@/features/left/parts';
import { CORAL, EDGE } from '@/features/media/parts';
import { getPreviousRoute } from '@/lib/lastRoute';
import { isTyped } from './contract';
import type { Addon } from './contract';
import { count } from './home';
import { NOT_SAVED } from './parts';
import { Picture } from './pictures';
import { fetchList, install } from './registry';
import type { Offer } from './registry';
import { Score, tileOf, useLooks } from './Shared';
import { fetchShelf, readTheirs } from './share';
import type { Theirs } from './share';
import { itemsOf, useStored } from './store';

const SORTS: Record<string, (a: Theirs, b: Theirs) => number> = {
  'Newest first': (a, b) => b.at - a.at,
  'Highest rated': (a, b) => b.rating - a.rating || b.at - a.at,
  // the ones without stars aren't the worst
  'Lowest rated': (a, b) => (a.rating || 9) - (b.rating || 9) || b.at - a.at,
  'A to Z': (a, b) => a.title.localeCompare(b.title)
};
const GRID: Record<Addon['shape'], string> = {
  portrait: 'grid-cols-5 min-[1180px]:grid-cols-6', square: 'grid-cols-4 min-[1180px]:grid-cols-5', wide: 'grid-cols-3 min-[1180px]:grid-cols-4'
};
const PAGE = 60;
const X = 'mx-auto max-w-[1320px] pl-11 pr-8 min-[1180px]:px-16';

/** One friend's shelf of one add-on, beside what you have of it yourself. */
export default function SharedPage() {
  const { handle = '', addon: id = '' } = useParams();
  const username = handle.replace(/^@/, '');
  return handle.startsWith('@') ? <Shelf key={`${username}/${id}`} username={username} id={id} /> : <NotFound />;
}

function Shelf({ username, id }: { username: string; id: string }) {
  const navigate = useNavigate();
  const [got, setGot] = useState<Awaited<ReturnType<typeof fetchShelf>> | undefined>();
  const [failed, setFailed] = useState(false);
  const look = useLooks([id])(id);
  const load = useCallback(async () => {
    setFailed(false);
    try { setGot(await fetchShelf(username, id)); } catch (e) {
      console.error('[RateAnything] friend’s shelf', e);
      setFailed(true);
    }
  }, [username, id]);
  useEffect(() => { void load(); }, [load]);

  if (got === null) return <NotFound />;
  if (got && got.who.id === libraryOwner()) return <Navigate to={`/addons/${id}`} replace />;
  const { addon, here } = look;
  const who = got?.who ?? { id: '', username, photo: null, colour: null };
  const name = addon?.name ?? got?.name ?? '';
  const profile = () => navigate(`/@${username}`);
  const sharing = !!got?.rows;
  const cars = addon?.word?.[1] ?? 'titles';

  return (
    <div className="min-h-full bg-ground text-ink">
      <HiddenRail label="Back" onBack={() => (getPreviousRoute() ? navigate(-1) : profile())} />
      <header style={tileOf(addon)}>
        <div className={`${X} flex min-h-30 items-center gap-4.5 py-4.5 min-[1180px]:min-h-44 min-[1180px]:gap-6 min-[1180px]:py-7`}>
          <button type="button" onClick={profile} aria-label={`Open ${username}’s profile`} className="shrink-0 cursor-pointer rounded-full max-[1179px]:[&>span]:size-15!">
            <Face p={who} size={84} />
          </button>
          <div className="min-w-0">
            <h1 className="text-[38px] font-extrabold leading-[1.02] tracking-[-0.035em] [overflow-wrap:anywhere] min-[1180px]:text-[56px]">{username}’s {name || 'shelf'}</h1>
            {here && got?.rows && got.rows.length > 0 && <Sum addon={addon!} ids={got.rows.map(r => r.item)} />}
          </div>
        </div>
      </header>
      {failed ? (
        <Panel title="Couldn’t load this shelf" text={`The connection dropped before ${username}’s ${cars} got here.`}>
          <button type="button" onClick={() => void load()} className={CORAL}>Try again</button>
        </Panel>
      ) : !got ? (
        <div aria-busy="true" aria-label="Loading the shelf" className={`${X} grid grid-cols-5 gap-6 pt-8`}>
          {Array.from({ length: 10 }, (_, i) => <Skeleton key={i} h={190} r={8} delay={i * 0.04} />)}
        </div>
      ) : !sharing ? (
        <Panel title={`${username} doesn’t share this shelf${name ? '' : ' with you'}`} text={here ? `Your own ${cars} are still where you left them.` : 'Only friends see each other’s add-on shelves, and only the ones they switched on.'}>
          <button type="button" onClick={here ? () => navigate(`/addons/${id}`) : profile} className={EDGE}>{here ? `Go to your ${cars}` : `Back to ${username}’s profile`}</button>
        </Panel>
      ) : !here ? (
        <Get id={id} name={name} username={username} cars={cars} />
      ) : got.rows!.length ? (
        <Titles addon={addon!} username={username} rows={got.rows!.map(r => readTheirs(r, addon!))} />
      ) : (
        <Panel title={`No ${cars} here yet`} text={`${username} shares this shelf but hasn’t added anything to it.`}>
          <button type="button" onClick={profile} className={EDGE}>Back to {username}’s profile</button>
        </Panel>
      )}
    </div>
  );
}

const Panel = ({ title, text, error, children }: { title: string; text: string; error?: string; children: React.ReactNode }) => (
  <div className={X}>
    <div className="max-w-140 pb-10 pt-16">
      <h2 className="text-[32px] font-bold leading-[1.12] tracking-[-0.025em]">{title}</h2>
      <p className="mb-5.5 mt-3 text-[17px] leading-[1.5] text-ink/74">{text}</p>
      {error && <p role="alert" className="mb-4 text-body text-coral-soft">{error}</p>}
      {children}
    </div>
  </div>
);

function Get({ id, name, username, cars }: { id: string; name: string; username: string; cars: string }) {
  const navigate = useNavigate();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [unknown, setUnknown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { void fetchList().then(l => setOffer(l.offers.find(o => o.addon.id === id) ?? null), () => setUnknown(true)); }, [id]);
  const go = async () => {
    setBusy(true);
    setError('');
    try { await install(offer!); } catch (e) { setError(errText(e, NOT_SAVED)); setBusy(false); }
  };
  return offer ? (
    <Panel title={`You don’t have ${name} yet`} text={`Install it to see ${username}’s shelf and rate ${cars} yourself.`} error={error}>
      <button type="button" disabled={busy} onClick={() => void go()} className={CORAL}>{busy ? 'Installing…' : `Install ${name}`}</button>
    </Panel>
  ) : (
    <Panel title={`You don’t have ${name} yet`} text={unknown ? 'We couldn’t reach the list of add-ons. Check your connection, then find it there.' : `It isn’t on our list, so ${username} got it from somewhere else. Ask them for the link to see this shelf.`}>
      <button type="button" onClick={() => navigate('/addons')} className={EDGE}>See add-ons</button>
    </Panel>
  );
}

function useMine(addon: Addon) {
  const { data } = useStored(() => itemsOf({ addon }), `mine:${addon.id}`);
  return useMemo(() => new Map(data?.map(i => [i.id, i])), [data]);
}
function Sum({ addon, ids }: { addon: Addon; ids: string[] }) {
  const mine = useMine(addon);
  // one typed in by hand exists on one computer only
  const both = ids.filter(i => !isTyped(i) && mine.has(i)).length;
  return <p className="mt-1.5 text-[15px] text-ink/86 min-[1180px]:mt-2.5 min-[1180px]:text-[17px]">{count(addon, ids.length)}.{both > 0 && ` You have ${both === ids.length ? (both === 1 ? 'it' : 'all of them') : `${both} of them`} too.`}</p>;
}

function Titles({ addon, username, rows }: { addon: Addon; username: string; rows: Theirs[] }) {
  const navigate = useNavigate();
  const mine = useMine(addon);
  const [status, setStatus] = useState<number | null>(null);
  const [sort, setSort] = useState('Newest first');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const tabs = [[null, 'All', rows.length] as const, ...addon.statuses.map((s, i) => [i, s, rows.filter(r => r.status === i).length] as const).filter(t => t[2])];
  const list = rows.filter(r => status === null || r.status === status).sort(SORTS[sort]);
  return (
    <>
      <div className="sticky top-0 z-20 border-b border-ink/10 bg-ground">
        <div className={`${X} flex h-15 items-center justify-between gap-5`}>
          <div role="group" aria-label="Show" className="flex min-w-0 gap-4.5 overflow-x-auto [scrollbar-width:none]! min-[1180px]:gap-6.5">
            {tabs.map(([key, label, n]) => (
              <button key={label} type="button" aria-pressed={status === key} onClick={() => { setStatus(key); setShown(PAGE); }}
                      className="h-15 shrink-0 cursor-pointer whitespace-nowrap border-y-3 border-transparent text-[15px] font-bold text-ink/66 -outline-offset-2! hover:text-ink aria-pressed:border-b-coral aria-pressed:text-ink">
                {label} <span className="font-semibold">{n}</span>
              </button>
            ))}
          </div>
          <div className="shrink-0 [&_[role=menu]]:left-auto [&_[role=menu]]:right-0">
            <Picker name="Sort" value={sort} active={sort !== 'Newest first'} options={Object.keys(SORTS).map(s => ({ value: s, label: s }))} openId={open} setOpenId={setOpen} onPick={v => { setSort(v); setShown(PAGE); }} />
          </div>
        </div>
      </div>
      <ul className={`${X} grid items-start gap-x-4.5 gap-y-6.5 pb-18 pt-8 min-[1180px]:gap-x-6 min-[1180px]:gap-y-9 ${GRID[addon.shape]}`}>
        {list.slice(0, shown).map(r => {
          const own = isTyped(r.id);
          const you = own ? undefined : mine.get(r.id);
          const body = (
            <>
              <Picture addon={addon} src={r.picture} name={r.title} className={own ? '' : 'transition-transform duration-200 motion-safe:group-hover:-translate-y-1'} />
              <b className="mt-2.75 block text-[16px] leading-[1.25] [overflow-wrap:anywhere]">{r.title}</b>
              <span className="mt-1.25 flex"><Score rating={r.rating} fav={r.fav} /></span>
              {r.status !== null && <span className="mt-1 block text-[14px] text-ink/72">{addon.statuses[r.status]}</span>}
              {you && (
                <span className="mt-2.25 flex items-center gap-2 border-t border-ink/14 pt-2.25 text-[14px] font-bold">
                  You {you.rating ? <Stars n={you.rating} size={15} /> : <span className="-ml-0.75 font-semibold">have it</span>}
                </span>
              )}
            </>
          );
          return (
            <li key={r.id} className="min-w-0">
              {own ? body : (
                <button type="button" className="group block w-full cursor-pointer text-left"
                        onClick={() => navigate(`/addons/${addon.id}/t/${encodeURIComponent(r.id)}`, { state: { from: `${username}’s ${addon.name}`, hit: { id: r.id, title: r.title, subtitle: '', picture: r.picture } } })}>
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {list.length > shown && <button type="button" onClick={() => setShown(n => n + PAGE)} className={`${EDGE} mx-auto -mt-6 mb-16 block`}>Show more</button>}
    </>
  );
}
