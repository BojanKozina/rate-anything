import { useState } from 'react';
import { useNavigate } from 'react-router';
import { HiddenRail } from '@/components/HiddenRail';
import { Seg } from '@/components/Seg';
import { Skeleton } from '@/components/Skeleton';
import { Cover, SMALL } from '@/components/controls';
import { getPreviousRoute } from '@/lib/lastRoute';
import { openAdd } from '@/app/layout/openAdd';
import { onlyWanted } from '@/features/library/shelf';
import { opensWith, titled } from '@/features/library/menuTag';
import type { MediaType } from '@/features/library/labels';
import { useSay } from '@/features/left/parts';
import { CORAL } from '@/features/media/parts';
import { restOf, useSoon, useSoonActs } from './data';
import { bestKnown, countdown, groupsOf, lineOf } from './rules';
import type { Group, Soon } from './rules';

type Kind = 'all' | MediaType;
const KINDS = [['all', 'All'], ['game', 'Games'], ['movie', 'Movies'], ['book', 'Books']] as const;
const NONE: Record<Kind, [string, string]> = {
  all: ['titles', 'Add something that isn’t out yet, or start a series. The next part shows up here by itself.'],
  game: ['games', 'When a game on your shelf gets a date, it goes here.'],
  movie: ['movies', 'When a movie on your shelf gets a date, it goes here.'],
  book: ['books', 'When a book on your shelf gets a date, it goes here.']
};
/** Of each month, until someone asks for the rest. */
const FIRST = 6;
const H2 = 'text-[26px] font-bold leading-[1.25] tracking-[-0.015em]';
const LINE = 'border-t border-ink/12';

/** Everything that isn't out yet: what you wait for, then what everybody waits for. */
export default function SoonPage() {
  const navigate = useNavigate();
  const [kind, setKind] = useState<Kind>('all');
  const [all, setAll] = useState<string[]>([]);
  /** Put on the shelf from here: they stay where they were pressed. */
  const [added, setAdded] = useState<string[]>([]);
  const { today, yours, known, failed, loading, retry } = useSoon();
  const { say, toast } = useSay();
  const acts = useSoonActs(say, { soon: true });

  const only = (s: Soon) => kind === 'all' || s.type === kind;
  const own = yours.filter(s => !added.includes(s.key));
  const mine = groupsOf(own.filter(only), today);
  const well = groupsOf(restOf(known, own, today).filter(only), today);
  const nothing = !loading && !failed && !own.length && !known?.length;
  const toggle = (s: Soon) => {
    setAdded(a => (a.includes(s.key) ? a : [...a, s.key]));
    void acts.toggle(s);
  };

  return (
    <div {...opensWith({ soon: true })} className="min-h-full bg-ground text-ink">
      <HiddenRail label="Back" onBack={() => (getPreviousRoute() ? navigate(-1) : navigate('/home'))} />
      <div className="mx-auto max-w-[1360px] px-12 pb-20 pt-6.5 min-[1180px]:pt-11">
        <header className="flex flex-wrap items-center justify-between gap-6">
          <h1 className="text-[40px] font-bold leading-[1.05] tracking-[-0.035em] min-[1180px]:text-[54px]">Coming up</h1>
          {!nothing && <Seg label="Type" value={kind} options={KINDS} onPick={setKind} />}
        </header>

        {loading ? (
          <div aria-busy="true" aria-label="Loading releases">
            <Waiting title="Yours" big n={4} />
            <Waiting title="Well known" n={6} />
          </div>
        ) : nothing ? (
          <Panel title="Nothing coming up" text="There’s nothing with a date right now. Titles you add before they’re out will wait here for you.">
            <button type="button" onClick={() => openAdd()} className={CORAL}>Find something</button>
          </Panel>
        ) : (
          <>
            {(mine.length > 0 || !failed) && <h2 className={`${H2} mb-3 mt-11`}>Yours</h2>}
            {mine.map(g => (
              <Month key={g.key} g={g} big>
                {g.items.map(s => <Row key={s.key} s={s} big today={today} busy={acts.busy === s.key} onOpen={() => void acts.open(s)} />)}
              </Month>
            ))}
            {!mine.length && !failed && (
              <div className={`${LINE} mt-3 max-w-150 pb-2.5 pt-6.5`}>
                <b className="text-[24px] leading-[1.12] tracking-[-0.025em]">None of your {NONE[kind][0]} are coming out soon</b>
                <p className="mt-3 text-[16px] leading-[1.5] text-ink/74">{NONE[kind][1]}</p>
              </div>
            )}
            {well.length > 0 && <h2 className={`${H2} mb-3 mt-18`}>Well known</h2>}
            {well.map(g => {
              const shown = all.includes(g.key) ? g.items : bestKnown(g.items, FIRST);
              const rest = g.items.length - shown.length;
              return (
                <Month key={g.key} g={g}>
                  {shown.map(s => {
                    const on = acts.itemOf(s);
                    return (
                      <Row key={s.key} s={s} today={today} busy={acts.busy === s.key} onOpen={() => void acts.open(s)}>
                        <button
                          type="button"
                          aria-pressed={!!on}
                          aria-label={on ? `Take ${s.title} off your shelf` : `Add ${s.title} to your shelf`}
                          disabled={acts.busy === s.key || (!!on && !onlyWanted(on))}
                          onClick={() => toggle(s)}
                          className={`${SMALL} w-28 shrink-0 px-0! ${on ? 'border-transparent! text-ink/68' : ''}`}
                        >
                          {on ? 'On your shelf' : 'Add'}
                        </button>
                      </Row>
                    );
                  })}
                  {rest > 0 && (
                    <button type="button" onClick={() => setAll(a => [...a, g.key])} className="col-span-full w-fit cursor-pointer text-[15px] font-bold text-ink/72 underline-offset-4 hover:text-ink hover:underline">
                      Show {rest} more
                    </button>
                  )}
                </Month>
              );
            })}
            {failed && (
              <Panel title="Couldn’t load what’s coming up" text="Your shelves are fine. This is only the list of release dates.">
                <button type="button" onClick={() => void retry()} className={CORAL}>Try again</button>
              </Panel>
            )}
          </>
        )}
      </div>
      {toast}
    </div>
  );
}

const Panel = ({ title, text, children }: { title: string; text: string; children: React.ReactNode }) => (
  <div className="max-w-140 pb-10 pt-16">
    <h2 className="text-[32px] font-bold leading-[1.12] tracking-[-0.025em]">{title}</h2>
    <p className="mb-5.5 mt-3 text-[17px] leading-[1.5] text-ink/74">{text}</p>
    {children}
  </div>
);

const SECTION = `${LINE} grid grid-cols-[120px_minmax(0,1fr)] gap-5 py-6.5 min-[1180px]:grid-cols-[190px_minmax(0,1fr)] min-[1180px]:gap-6`;
const GRID = 'grid gap-x-7 gap-y-5 min-[1180px]:gap-x-12 min-[1180px]:gap-y-6 min-[1180px]:grid-cols-2';

/** The small covers need the whole width in a small window; the big ones always go two by two. */
const Month = ({ g, big, children }: { g: Group; big?: boolean; children: React.ReactNode }) => (
  <section aria-label={`${g.name} ${g.year}`.trim()} className={SECTION}>
    <h3 className="text-[19px] font-bold leading-[1.15] tracking-[-0.02em] min-[1180px]:text-[24px]">
      {g.name}
      {g.year && <small className="mt-[3px] block text-[15px] font-semibold tracking-normal text-ink/62">{g.year}</small>}
    </h3>
    <div className={`${GRID} ${big ? 'grid-cols-2' : ''}`}>{children}</div>
  </section>
);

const SIZE = (big?: boolean) => (big ? 'h-24 w-18 min-[1180px]:h-32 min-[1180px]:w-24' : 'h-22 w-16.5');

function Row({ s, big, today, busy, onOpen, children }: { s: Soon; big?: boolean; today: string; busy: boolean; onOpen: () => void; children?: React.ReactNode }) {
  const left = countdown(s, today);
  return (
    <div {...titled({ ...s, releaseDate: s.date })} className="flex min-w-0 items-center gap-3 min-[1180px]:gap-4.5">
      <button type="button" disabled={busy} onClick={onOpen} className="group flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 text-left disabled:cursor-wait min-[1180px]:gap-4.5">
        <Cover src={s.cover} alt="" className={`shrink-0 rounded-md transition-transform duration-200 motion-safe:group-hover:-translate-y-0.75 ${SIZE(big)}`} />
        <span className="flex min-w-0 flex-col gap-[3px] text-[15px]">
          <b className={`line-clamp-2 leading-[1.2] [overflow-wrap:anywhere] ${big ? 'text-[17px] tracking-[-0.015em] min-[1180px]:text-[21px]' : 'text-[17px]'}`} title={s.title}>{s.title}</b>
          <span className="text-ink/62">{lineOf(s)}</span>
          {s.why && <span className="mt-[5px] font-bold">{s.why}</span>}
        </span>
      </button>
      {(left.big || left.small) && (
        <span className="flex min-w-13 shrink-0 flex-col items-end text-right">
          {left.big && <b className={`font-extrabold leading-none tracking-[-0.03em] tabular-nums ${big ? 'text-[28px] min-[1180px]:text-[40px]' : 'text-[24px] min-[1180px]:text-[26px]'}`}>{left.big}</b>}
          <small className={`mt-[3px] max-w-24 text-[14px] leading-[1.25] ${left.now ? 'font-bold' : 'text-ink/68'} ${left.big ? '' : 'font-semibold'}`}>{left.small}</small>
        </span>
      )}
      {children}
    </div>
  );
}

const Waiting = ({ title, big, n }: { title: string; big?: boolean; n: number }) => (
  <>
    <h2 className={`${H2} mt-11`}>{title}</h2>
    <div className={`${SECTION} mt-3`}>
      <Skeleton h={24} w={110} r={5} />
      <div className={`${GRID} grid-cols-2`}>
        {Array.from({ length: n }, (_, i) => (
          <div key={i} className="flex items-center gap-4.5">
            <Skeleton className={SIZE(big)} r={6} delay={i * 0.04} />
            <div className="flex flex-1 flex-col gap-2.5"><Skeleton h={16} w="70%" r={5} delay={i * 0.04} /><Skeleton h={13} w="42%" r={5} delay={i * 0.04} /></div>
          </div>
        ))}
      </div>
    </div>
  </>
);
