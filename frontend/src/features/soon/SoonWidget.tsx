import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { openAdd } from '@/app/layout/openAdd';
import { ChevronLeft, ChevronRight } from '@/components/icons';
import { Cover, EmptyState, Head, Pad } from '@/features/home/widgets/shell';
import type { WidgetProps } from '@/features/home/widgets/widgets';
import { titled } from '@/features/library/menuTag';
import { useSay } from '@/features/left/parts';
import { restOf, useSoon, useSoonActs } from './data';
import { countdown, lineOf } from './rules';
import type { Soon } from './rules';

const NONE = { all: 'Nothing coming up', game: 'No games coming up', movie: 'No movies coming up', book: 'No books coming up' };
const ARROW = 'no-drag flex h-7 w-6.5 cursor-pointer items-center justify-center rounded-control text-ink/72 hover:bg-ink/9 hover:text-ink';

/** What is out next. Only days: "sometime in 2027" is nothing to count down to. */
export function SoonWidget({ media, onMedia, w, h }: WidgetProps) {
  const navigate = useNavigate();
  const { today, yours, known, failed, loading, retry } = useSoon();
  const { say, toast } = useSay();
  const acts = useSoonActs(say, { page: 0 });
  const [at, setAt] = useState(0);
  const list = useMemo(
    () => [...yours, ...restOf(known, yours, today)].filter(s => s.date && s.precision === 'day' && (media === 'all' || s.type === media)),
    [yours, known, today, media]
  );
  const page = () => navigate('/coming-up');
  const title = <button type="button" onClick={page} className="no-drag cursor-pointer hover:text-ink hover:underline">Coming up</button>;
  const cols = w >= 6 ? 2 : 1;

  if (h === 1 && cols === 1 && list.length) {
    const n = Math.min(at, list.length - 1);
    const s = list[n];
    const left = countdown(s, today);
    const step = (by: number) => setAt((n + by + list.length) % list.length);
    return (
      <div {...titled({ ...s, releaseDate: s.date })} className="relative flex h-full">
        <button type="button" disabled={acts.busy === s.key} onClick={() => void acts.open(s)} aria-label={`Open ${s.title}`} className={`no-drag h-full shrink-0 cursor-pointer overflow-hidden ${w === 3 ? 'w-26' : 'w-30'}`}>
          <Cover src={s.cover} alt={s.title} className="h-full w-full" />
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-0.75 pb-4 pl-4 pr-3 pt-3.5">
          <div className="mb-auto flex h-7 items-center text-body font-bold text-ink/72">
            <span className="min-w-0 flex-1 truncate">{title}</span>
            <button type="button" aria-label="Previous" onClick={() => step(-1)} className={ARROW}><ChevronLeft size={16} /></button>
            <button type="button" aria-label="Next" onClick={() => step(1)} className={ARROW}><ChevronRight size={16} /></button>
          </div>
          <b title={s.title} className="line-clamp-2 text-[18px] leading-[1.18] tracking-[-0.02em] [overflow-wrap:anywhere]">{s.title}</b>
          <span className="text-meta text-ink/66">{left.now ? <b className="text-ink">Out today</b> : <><b className="text-[17px] text-ink tabular-nums">{left.big}</b> {left.small}</>}</span>
          <span className="truncate text-meta text-ink/66">{s.why || lineOf(s)}</span>
        </div>
        {toast}
      </div>
    );
  }

  return (
    <Pad className="!gap-2 !pb-4 !pt-3">
      <Head title={title} media={media} onMedia={onMedia} />
      {list.length ? (
        <div className="grid min-h-0 flex-1 gap-x-6" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${h === 1 ? 1 : 4}, minmax(0, 1fr))` }}>
          {list.slice(0, cols * (h === 1 ? 1 : 4)).map(s => <Row key={s.key} s={s} today={today} big={h === 1} busy={acts.busy === s.key} onOpen={() => void acts.open(s)} />)}
        </div>
      ) : loading ? (
        <div aria-busy="true" aria-label="Loading what’s coming up" className="flex-1" />
      ) : failed ? (
        <EmptyState title="Couldn’t load this" action={{ label: 'Try again', onClick: () => void retry() }}>Something went wrong on our side.</EmptyState>
      ) : (
        <EmptyState title={NONE[media]} action={h > 1 ? { label: 'Find something', onClick: () => openAdd(media === 'all' ? null : media) } : undefined}>
          Add something that isn’t out yet and it counts down here.
        </EmptyState>
      )}
      {toast}
    </Pad>
  );
}

function Row({ s, today, big, busy, onOpen }: { s: Soon; today: string; big: boolean; busy: boolean; onOpen: () => void }) {
  const left = countdown(s, today);
  return (
    <button type="button" {...titled({ ...s, releaseDate: s.date })} disabled={busy} onClick={onOpen}
            className="no-drag -mx-2 flex min-h-0 min-w-0 cursor-pointer items-center gap-3 rounded-control px-2 text-left hover:bg-ink/5 disabled:cursor-wait">
      <Cover src={s.cover} alt="" className={`shrink-0 rounded-[5px] ${big ? 'h-22 w-16.5' : 'h-16 w-12'}`} />
      <span className="min-w-0 flex-1">
        <b className="block truncate text-body leading-[1.3]" title={s.title}>{s.title}</b>
        <span className="block truncate text-meta text-ink/66">{lineOf(s)}</span>
      </span>
      <span className="flex min-w-9 shrink-0 flex-col items-end">
        <b className="text-[20px] font-extrabold leading-none tracking-[-0.02em] tabular-nums">{left.big}</b>
        <small className="mt-0.5 text-[13px] text-ink/66">{left.small}</small>
      </span>
    </button>
  );
}
