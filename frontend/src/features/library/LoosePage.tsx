import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { motion } from 'motion/react';
import { HiddenRail } from '@/components/HiddenRail';
import { Seg } from '@/components/Seg';
import { Skeleton } from '@/components/Skeleton';
import { Cover } from '@/components/controls';
import { ServerError } from '@/components/errors/pages';
import { useReducedMotion } from '@/components/motion';
import { Stars } from '@/components/stars';
import { getPreviousRoute } from '@/lib/lastRoute';
import { errText } from './api';
import { countWord } from './loose';
import type { LooseEnd, Part } from './loose';
import type { MediaType } from './labels';
import { QUIET_LINK, WantButton, useNext } from './NextPart';
import { STATUS } from './shelf';
import { putAway, useLooseEnds } from './useLooseEnds';
import { opensWith, titled } from './menuTag';

type Kind = 'all' | MediaType;
const KINDS = [['game', 'Games'], ['movie', 'Movies'], ['book', 'Books']] as const;

/** Every series you started and never finished, with the next part of each ready. */
export default function LoosePage() {
  const navigate = useNavigate();
  const asked = (useLocation().state as { kind?: Kind } | null)?.kind;
  const [kind, setKind] = useState<Kind>(asked ?? 'all');
  const { ends, away, failed, retry } = useLooseEnds();
  const next = useNext({ loose: true });
  const reduced = useReducedMotion();
  const page = useRef<HTMLDivElement>(null);
  const back = () => (getPreviousRoute() ? navigate(-1) : navigate('/home'));

  if (failed) return <ServerError onRetry={async () => { await retry(); return false; }} />;

  const kinds = KINDS.filter(([k]) => ends?.some(z => z.type === k));
  // the last series of a type can be put away while its filter is on
  const shown = kinds.some(([k]) => k === kind) ? kind : 'all';
  const list = (ends ?? []).filter(z => shown === 'all' || z.type === shown);

  const set = async (z: LooseEnd, on: boolean) => {
    const at = Math.max(0, list.indexOf(z));
    try {
      await putAway(z.id, on);
      // the button that was pressed has gone with its row: the next row's takes over
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        const rows = page.current?.querySelectorAll<HTMLElement>('[data-done]');
        (rows?.[Math.min(at, rows.length - 1)] ?? page.current?.querySelector<HTMLElement>('h1'))?.focus({ preventScroll: true });
      });
      next.say(on ? { text: `${z.name} put away`, undo: () => { next.say(null); void set(z, false); } } : null);
    } catch (e) {
      next.say({ text: errText(e, 'Could not save that. Try again.') });
    }
  };

  return (
    <div ref={page} {...opensWith({ loose: true })} className="min-h-full bg-ground text-ink">
      <HiddenRail label="Back" onBack={back} />
      <div className="mx-auto max-w-[1360px] px-12 pb-15 pt-6.5 min-[1180px]:pt-11">
        <header className="mb-5 flex items-center justify-between gap-6 min-[1180px]:mb-7.5">
          <h1 tabIndex={-1} className="text-[40px] outline-none! font-bold leading-[1.05] tracking-[-0.035em] min-[1180px]:text-[54px]">
            {!ends ? 'Loose ends' : list.length ? `${countWord(list.length)} series you never finished` : 'No loose ends'}
          </h1>
          {kinds.length > 1 && <Seg label="Type" value={shown} options={[['all', 'All'], ...kinds]} onPick={setKind} />}
        </header>

        {!ends && (
          <div aria-busy="true" aria-label="Loading your series" className="flex flex-col gap-4">
            {[0, 1, 2].map(i => <Skeleton key={i} h={148} delay={i * 0.05} />)}
          </div>
        )}
        {list.map(z => (
          <motion.section
            key={z.id}
            layout={reduced ? false : 'position'}
            transition={{ duration: 0.42, ease: [0.22, 0.9, 0.24, 1] }}
            aria-label={z.name}
            className="grid grid-cols-[180px_minmax(0,1fr)_150px] items-center gap-5.5 border-t border-ink/10 py-3.5 min-[1180px]:grid-cols-[240px_minmax(0,1fr)_172px] min-[1180px]:gap-8 min-[1180px]:py-4.5"
          >
            <div className="min-w-0">
              <h2 className="text-[20px] font-bold leading-[1.15] tracking-[-0.02em] [overflow-wrap:anywhere] min-[1180px]:text-[22px]">{z.name}</h2>
              <p className="mt-[5px] text-[15px] leading-[1.35] text-ink/62">{z.progress}</p>
            </div>
            <Parts z={z} order={list.map(x => x.id).join()} busy={next.busy === z.id} onOpen={p => void next.open(z, p)} />
            <div className="flex flex-col gap-2.5">
              <WantButton z={z} next={next} size="m" />
              <button type="button" data-done aria-label={`I’m done with ${z.name}`} onClick={() => void set(z, true)} className={`${QUIET_LINK} h-6`}>
                I’m done with it
              </button>
            </div>
          </motion.section>
        ))}

        {ends && !list.length && (
          <p className="text-[18px] text-ink/62">
            {away.length ? 'Everything left is put away.' : 'When you finish part of a series, the next one shows up here.'}
          </p>
        )}
        {away.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-ink/10 py-5.5 text-[14px]">
            <span className="text-ink/62">Put away</span>
            {away.map(z => (
              <button key={z.id} type="button" aria-label={`Bring back ${z.name}`} onClick={() => void set(z, false)} className={`${QUIET_LINK} h-6`}>
                {z.name}
              </button>
            ))}
          </div>
        )}
      </div>
      {next.toast}
    </div>
  );
}

/** The whole series in order. A long one scrolls, starting where the next part is in view. */
function Parts({ z, order, busy, onOpen }: {
  z: LooseEnd;
  /** Changes when the rows do: a row that moves in the page loses its scroll position. */
  order: string;
  busy: boolean;
  onOpen: (p: Part) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[data-next]');
    if (row.current && on) row.current.scrollLeft = on.offsetLeft - 190;
  }, [z.next.externalId, order]);

  return (
    <div ref={row} className="relative -mx-1.5 flex min-w-0 gap-2.25 overflow-x-auto overflow-y-hidden px-1.5 pb-1 pt-1.5 scrollbar-thin [scrollbar-color:rgba(255,255,255,0.18)_transparent] min-[1180px]:gap-3">
      {z.parts.map(p => {
        const done = p.status === STATUS.finished;
        const isNext = p === z.next;
        const state = done ? `finished${p.rating ? `, ${p.rating} stars` : ''}` : isNext ? 'next' : p.out ? 'later' : 'not out yet';
        return (
          <button
            key={p.externalId}
            {...titled({ ...p, type: z.type })}
            type="button"
            data-next={isNext || undefined}
            disabled={busy}
            aria-label={`${p.title}, ${state}`}
            title={p.title}
            onClick={() => onOpen(p)}
            className="group w-16.5 shrink-0 cursor-pointer text-left disabled:cursor-wait min-[1180px]:w-21"
          >
            <Cover
              src={p.cover}
              alt={p.title}
              className={`aspect-3/4 w-full rounded-[5px] transition-opacity duration-200 ${
                isNext
                  ? 'outline-2 outline-offset-3 outline-coral'
                  : done ? '' : 'opacity-30 group-hover:opacity-100 group-focus-visible:opacity-100'
              }`}
            />
            <span className={`mt-[7px] flex h-4.5 items-center whitespace-nowrap text-[13px] font-bold ${isNext ? 'text-ink' : 'text-ink/62'}`}>
              {done ? (p.rating ? <Stars n={p.rating} size={12} /> : 'Done') : isNext ? 'Next' : p.out ? '' : 'Not out'}
            </span>
          </button>
        );
      })}
    </div>
  );
}
