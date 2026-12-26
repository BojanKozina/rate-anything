import type { Addon, Item } from './contract';
import { NO_STATUS, count, one, roomsOf, tintUp, topOf } from './home';
import { roomShade } from './Room';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HALVES = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const halves = (n: number) => `${Math.floor(n) || ''}${n % 1 ? '½' : ''}`;

type Bar = { key: string; label: string; n: number; says?: string };

/** The shelf in numbers, at the end of an add-on's page. */
export function Stats({ addon, shelf, at }: { addon: Addon; shelf: Item[]; at: number }) {
  const rated = shelf.filter(i => i.rating > 0);
  const year = new Date().getFullYear();
  const added = shelf.map(i => new Date(i.added)).filter(d => d.getFullYear() === year);
  const top = topOf(addon, shelf, 6);
  const status = roomsOf(addon, shelf, null).filter(r => r.key !== NO_STATUS || addon.statuses.length);
  return (
    <section id="addon-stats" aria-label="Stats" style={{ ...roomShade(at), '--bar': tintUp(addon.color) } as React.CSSProperties}
             className="grid scroll-mt-13 grid-cols-[150px_minmax(0,1fr)] gap-6 px-(--x) pb-12 pt-8 last:grow last:content-start min-[1101px]:grid-cols-[200px_minmax(0,1fr)] min-[1101px]:gap-9 min-[1101px]:pb-18 min-[1101px]:pt-10">
      <div>
        <h2 className="text-[28px] font-extrabold leading-[1.02] tracking-[-0.025em] min-[1101px]:text-[44px]">Stats</h2>
        <p className="mt-2 text-body text-ink/80 min-[1101px]:text-[17px]">{count(addon, shelf.length)}, {rated.length} rated</p>
      </div>
      <div className="grid grid-cols-2 gap-x-9 gap-y-8.5 min-[1101px]:gap-x-14 min-[1101px]:gap-y-11">
        <Chart title="Your ratings">
          {rated.length ? <Columns bars={HALVES.map(h => ({ key: String(h), label: halves(h), says: `${h} ${h === 1 ? 'star' : 'stars'}`, n: rated.filter(i => i.rating === h).length }))} />
            : <p className="max-w-[22em] text-[16px] leading-[1.5] text-ink/82">Nothing rated yet. Give {one(addon)} some stars and it shows up here.</p>}
        </Chart>
        <Chart title={`Added each month in ${year}`}>
          <Columns bars={MONTHS.map((m, k) => ({ key: m, label: m, n: added.filter(d => d.getMonth() === k).length }))} />
        </Chart>
        {addon.statuses.length > 0 && <Chart title="By status"><Rows bars={status.map(r => ({ key: r.key, label: r.name, n: r.all }))} /></Chart>}
        {top.length > 0 && <Chart title={`Most common ${addon.countBy!.toLowerCase()}`}><Rows bars={top.map(([v, n]) => ({ key: v, label: v, n }))} /></Chart>}
      </div>
    </section>
  );
}

const Chart = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="min-w-0">
    <h3 className="mb-4.5 text-[18px] font-bold tracking-[-0.01em]">{title}</h3>
    {children}
  </div>
);
const most = (bars: Bar[]) => Math.max(1, ...bars.map(b => b.n));

const Columns = ({ bars }: { bars: Bar[] }) => (
  <ul className="flex h-40 gap-1 min-[1101px]:h-47.5 min-[1101px]:gap-1.75">
    {bars.map(b => (
      <li key={b.key} aria-label={`${b.says ?? b.label}: ${b.n}`} className="flex min-w-0 flex-1 flex-col items-center tabular-nums">
        <span aria-hidden className="flex w-full min-h-0 flex-1 flex-col items-center justify-end">
          {b.n > 0 && <em className="text-[14px] font-bold not-italic leading-[22px]">{b.n}</em>}
          {/* the number above takes its room from the tallest */}
          <i className={`min-h-0.5 w-full bg-(--bar) ${b.n ? 'rounded-t-[3px]' : 'opacity-40'}`} style={{ height: `calc((100% - 22px) * ${b.n / most(bars)})` }} />
        </span>
        <span aria-hidden className="mt-2 text-[12px] leading-5 text-ink/80 min-[1101px]:text-[13px]">{b.label}</span>
      </li>
    ))}
  </ul>
);

const Rows = ({ bars }: { bars: Bar[] }) => (
  <ul className="grid gap-3.5">
    {bars.map(b => (
      <li key={b.key} className="grid grid-cols-[106px_minmax(0,1fr)_28px] items-center gap-2.5 text-[15px] min-[1101px]:grid-cols-[118px_minmax(0,1fr)_32px] min-[1101px]:gap-3.5">
        <span className="truncate" title={b.label}>{b.label}</span>
        <i aria-hidden className="block h-3.5 min-w-0.5 rounded-r-[3px] bg-(--bar)" style={{ width: `${(b.n / most(bars)) * 100}%` }} />
        <b className="text-right tabular-nums">{b.n}</b>
      </li>
    ))}
  </ul>
);
