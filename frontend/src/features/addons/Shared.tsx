/** What friends share from their add-ons, wherever it shows up. */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { HugeiconsIcon } from '@hugeicons/react';
import { Heart } from '@/components/icons';
import { Stars } from '@/components/stars';
import { SMALL } from '@/components/controls';
import { Face } from '@/components/Face';
import { HEAD } from '@/features/media/parts';
import { safePicture } from './contract';
import type { Addon } from './contract';
import { count, shade } from './home';
import { ICON } from './icons';
import { Picture } from './pictures';
import { fetchList } from './registry';
import { canShare, fetchShelves, friendsWith } from './share';
import type { ShelfCard } from './share';
import { installed, useStored } from './store';

export type Look = { addon: Addon | null; /** Installed here, so its pictures may load. */ here: boolean };
/**
 * How to show an add-on someone else uses: the installed one, else what our list says about it,
 * else nothing but a colour. Its pictures come from the friend, so they load only from the
 * websites an installed add-on may reach anyway: any other address could tell who looked.
 */
export function useLooks(ids: readonly string[]): (id: string) => Look {
  const { data } = useStored(installed, 'installed');
  const [list, setList] = useState<Addon[]>([]);
  const own = (id: string) => data?.find(r => r.on && r.off === null && r.addon.id === id)?.addon;
  const unknown = !!data && ids.some(id => !own(id));
  useEffect(() => {
    if (unknown) void fetchList().then(l => setList(l.offers.map(o => o.addon)), () => {});
  }, [unknown]);
  return id => {
    const mine = own(id);
    return { addon: mine ?? list.find(a => a.id === id) ?? null, here: !!mine };
  };
}

export const tileOf = (addon: Addon | null) => ({ background: `rgb(${shade(addon?.color ?? null).join()})` });
export const shelfPath = (username: string, addon: string) => `/@${username}/addons/${addon}`;

/** One of a friend's pictures, or the add-on's colour and sign where it can't load. */
export function TheirPicture({ look, src, title, className }: { look: Look; src: string | null; title: string; className: string }) {
  const safe = look.here && look.addon ? safePicture(src, look.addon.hosts) : null;
  return (
    <span className={`block shrink-0 overflow-hidden ${className}`}>
      {safe ? <Picture addon={look.addon!} src={safe} name={title} className="h-full rounded-none!" /> : (
        <span aria-hidden style={tileOf(look.addon)} className="flex h-full w-full items-center justify-center text-ink/70">
          <HugeiconsIcon icon={ICON[look.addon?.icon ?? 'puzzle']} size={22} strokeWidth={1.7} />
        </span>
      )}
    </span>
  );
}

export const Score = ({ rating, fav }: { rating: number; fav: boolean }) => (
  <span className="flex min-h-4.5 items-center gap-2 text-[14px] text-ink/66">
    {fav && <span role="img" aria-label="Favourite"><Heart size={14} on className="text-ink" /></span>}
    {rating ? <Stars n={rating} size={15} /> : 'Not rated'}
  </span>
);

const CARD = { wide: ['w-[43%]', 'aspect-3/2', 2], square: ['w-[28%]', 'aspect-square', 3], portrait: ['w-[19%]', 'aspect-[11/16]', 4] } as const;
/** The add-on shelves on a profile: a friend's, or on your own the ones friends can see. */
export function ProfileShelves({ who, mine, onlyMe }: { who: { id: string; username: string }; mine: boolean; onlyMe: boolean }) {
  const navigate = useNavigate();
  const { data: rows } = useStored(installed, 'installed');
  const { data } = useStored(() => fetchShelves(who.id), `shelves:${who.id}`);
  const look = useLooks(data?.map(s => s.addon) ?? []);
  if (!data) return null;
  const others = rows?.filter(r => r.on && r.off === null && !data.some(s => s.addon === r.addon.id)).length ?? 0;
  if (!data.length && (!mine || !others)) return null;
  const n = data.length;
  const line = onlyMe ? 'Your profile is set to Only me, so nobody sees these'
    : !n ? 'Only you can see your add-on shelves'
    : `Friends see ${n === 1 ? 'this shelf' : `these ${n} shelves`}.${others ? ` ${others} more ${others === 1 ? 'is' : 'are'} only for you` : ''}`;
  return (
    <section aria-label="Add-ons" className="mb-11">
      <div className="mb-4 flex min-h-8 flex-wrap items-center gap-x-3.5 gap-y-1 text-[15px]">
        <h2 className="text-[20px] font-bold tracking-[-0.015em]">Add-ons</h2>
        {mine && <span className="text-ink/62">{line}</span>}
        {mine && <button type="button" onClick={() => navigate('/settings/addons')} className={`${SMALL} ml-auto`}>Change what friends see</button>}
      </div>
      {n > 0 && (
        <div className="grid grid-cols-3 gap-4 min-[1180px]:gap-6">
          {data.map(s => <Card key={s.addon} s={s} look={look(s.addon)} onOpen={() => navigate(mine ? `/addons/${s.addon}` : shelfPath(who.username, s.addon))} />)}
        </div>
      )}
    </section>
  );
}
function Card({ s, look, onOpen }: { s: ShelfCard; look: Look; onOpen: () => void }) {
  const { addon, here } = look;
  const [width, ratio, most] = CARD[addon?.shape ?? 'square'];
  const pictures = here ? s.pictures.flatMap(p => safePicture(p, addon!.hosts) ?? []).slice(0, most) : [];
  const says = addon ? count(addon, s.titles) : `${s.titles} ${s.titles === 1 ? 'title' : 'titles'}`;
  const name = addon?.name ?? s.name;
  return (
    <button type="button" onClick={onOpen} aria-label={`${name}, ${says}`} className="group flex min-w-0 cursor-pointer flex-col text-left">
      <span style={tileOf(addon)} className="flex h-26 items-center justify-center gap-1.5 overflow-hidden rounded-card px-2.5 min-[1180px]:h-37 min-[1180px]:gap-2.5 min-[1180px]:px-4">
        {pictures.length ? pictures.map(p => <span key={p} className={`${width} ${ratio} max-h-[80%] overflow-hidden rounded-[5px]`}><Picture addon={addon!} src={p} className="h-full rounded-none!" /></span>)
          : <HugeiconsIcon aria-hidden icon={ICON[addon?.icon ?? 'puzzle']} size={48} strokeWidth={1.4} className="text-ink/70" />}
      </span>
      <b className="mt-3 truncate text-[17px] underline-offset-4 group-hover:underline">{name}</b>
      <span className="mt-0.5 text-[14px] text-ink/62">{says}</span>
    </button>
  );
}

/** On the page of one title: the friends who have it too. Nobody has it, nothing shows. */
export function FriendsHere({ addon, item }: { addon: Addon; item: string }) {
  const navigate = useNavigate();
  const { data } = useStored(() => friendsWith(addon, item), `with:${addon.id}:${item}`);
  if (!canShare(addon.id) || !data?.length) return null;
  const n = data.length;
  return (
    <section>
      <h2 className={HEAD}>Friends</h2>
      <p className="mb-3 mt-1 text-[15px] text-ink/62">{n} {n === 1 ? 'friend has' : 'friends have'} this {addon.word?.[0] ?? 'title'}</p>
      <div className={`grid gap-x-5 ${n > 3 ? 'min-[1300px]:grid-cols-2' : ''}`}>
        {data.map(f => (
          <button key={f.who.id} type="button" onClick={() => navigate(shelfPath(f.who.username, addon.id))}
                  aria-label={`${f.who.username}’s shelf`}
                  className="-mx-2.5 grid min-h-17 cursor-pointer grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3.5 rounded-control px-2.5 py-2 text-left hover:bg-ink/5">
            <Face p={f.who} size={44} />
            <span className="min-w-0 text-[14px]">
              <b className="block truncate text-[16px]">{f.who.username}</b>
              {f.status !== null && <span className="block truncate text-ink/62">{addon.statuses[f.status]}</span>}
            </span>
            <Score rating={f.rating} fav={f.fav} />
          </button>
        ))}
      </div>
    </section>
  );
}
