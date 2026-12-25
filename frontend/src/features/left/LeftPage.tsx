import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { HiddenRail } from '@/components/HiddenRail';
import { Skeleton } from '@/components/Skeleton';
import { Cover, SMALL } from '@/components/controls';
import { ServerError } from '@/components/errors/pages';
import { useReducedMotion } from '@/components/motion';
import { Stars } from '@/components/stars';
import { CORAL, EDGE, HEAD } from '@/features/media/parts';
import { when } from '@/features/notifications/data';
import { getPreviousRoute } from '@/lib/lastRoute';
import { KNOWN, answerLeft, choices, keptState, openLeave, sentState, useFriends, useLeft } from './data';
import type { Answer, Left, Tone } from './data';
import { Face, Paper, useSay } from './parts';
import { opensWith, titled } from '@/features/library/menuTag';

const TONE: Record<Tone, string> = { mint: 'text-mint', gold: 'text-ink', dim: 'text-ink/64' };
const KIND = { game: 'Game', movie: 'Movie', book: 'Book' } as const;
const EASE = 'cubic-bezier(.22,.9,.24,1)';

/** What friends left you, one at a time on the big spot, and what became of what you left them. */
export default function LeftPage() {
  const navigate = useNavigate();
  /** The title a notification was about: it takes the big spot. */
  const asked = (useLocation().state as { media?: number } | null)?.media;
  const left = useLeft();
  const { inbox, waiting, kept, sent } = left;
  const friends = useFriends(true);
  const { say, toast } = useSay();
  const reduced = useReducedMotion();
  const [picked, setPicked] = useState<number | null>(null);
  const hero = waiting.find(z => z.id === picked) ?? (picked === null ? waiting.find(z => z.media.id === asked) : undefined) ?? waiting[0];

  const page = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLElement>(null);
  /** Where the clicked row's cover was, for the flight up; `true` slides the next one in. */
  const from = useRef<DOMRect | true | null>(null);
  useLayoutEffect(() => {
    const a = from.current;
    from.current = null;
    const el = stage.current;
    if (!a || !el || reduced || !el.animate) return;
    if (a === true) {
      el.animate([{ opacity: 0, transform: 'translateX(46px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: EASE });
      return;
    }
    const cover = el.querySelector<HTMLElement>('[data-cover]')!;
    const b = cover.getBoundingClientRect();
    cover.animate(
      [
        { transformOrigin: '0 0', transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${a.width / b.width},${a.height / b.height})` },
        { transformOrigin: '0 0', transform: 'none' }
      ],
      { duration: 460, easing: EASE }
    );
    const [note, ...rest] = el.lastElementChild!.children;
    note.animate([{ opacity: 0, transform: 'translateY(-26px) rotate(3deg)' }, { opacity: 1 }], { duration: 380, delay: 160, easing: EASE, fill: 'backwards' });
    rest.forEach(e => e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 140, fill: 'backwards' }));
  }, [hero?.id, reduced]);

  /** The place in "Also waiting" that was just answered: its buttons are gone, the next one's take over. */
  const answered = useRef<number | null>(null);
  useEffect(() => {
    const at = answered.current;
    answered.current = null;
    if (at === null || document.activeElement !== document.body) return;
    const rows = page.current?.querySelectorAll<HTMLElement>('[data-answer]');
    (rows?.[Math.min(at, rows.length - 1)] ?? stage.current?.querySelector<HTMLElement>('button') ?? page.current?.querySelector<HTMLElement>('h1'))?.focus({ preventScroll: true });
  }, [waiting.length]);

  if (left.failed) return <ServerError onRetry={async () => { await left.retry(); return false; }} />;

  const open = (z: Left) => navigate(`/${z.media.type}s/${z.media.id}`, { state: { left: true } });
  const answer = (z: Left, how: Answer) => {
    if (z.id === hero?.id) from.current = true;
    answered.current = Math.max(0, others.indexOf(z));
    void answerLeft(z, how, say);
  };
  const pick = (z: Left, row: HTMLElement, keyboard: boolean) => {
    from.current = row.querySelector('[data-cover]')!.getBoundingClientRect();
    setPicked(z.id);
    // the page scrolls in the app's own box
    page.current?.scrollIntoView({ block: 'start' });
    if (keyboard) requestAnimationFrame(() => stage.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }));
  };
  const alone = friends?.length === 0;
  const others = waiting.filter(z => z !== hero);

  return (
    <div ref={page} {...opensWith({ left: true })} className="min-h-full bg-ground text-ink">
      <HiddenRail label="Back" onBack={() => (getPreviousRoute() ? navigate(-1) : navigate('/home'))} />
      <div className="mx-auto max-w-[1360px] px-12 pb-15 pt-6.5 min-[1181px]:pt-11">
        <header className="mb-5 flex items-center justify-between gap-6 min-[1181px]:mb-7.5">
          <h1 tabIndex={-1} className="text-[40px] outline-none! font-bold leading-[1.05] tracking-[-0.035em] min-[1181px]:text-[54px]">Left for you</h1>
          {(hero || sent.length > 0) && !alone && (
            <button type="button" onClick={() => openLeave()} className={EDGE}>Leave something for a friend</button>
          )}
        </header>

        {!inbox ? (
          <div aria-busy="true" aria-label="Loading"><Skeleton h={320} /></div>
        ) : hero ? (
          <Hero ref={stage} z={hero} mine={left.mineOf(hero.media.id)} onOpen={() => open(hero)} onAnswer={how => answer(hero, how)} />
        ) : (
          <div data-tour="left" className="pb-2 pt-3">
            <h2 className={HEAD}>{alone ? 'Nobody here yet' : 'Nothing waiting for you'}</h2>
            <p className="mb-5.5 mt-2.5 max-w-140 text-[17px] leading-normal text-ink/62">
              {alone
                ? 'Friends can leave titles on your shelf with a short note. Find one and leave them the first.'
                : 'When a friend leaves you something, it waits here with their note.'}
            </p>
            <button type="button" className={CORAL} onClick={() => (alone ? navigate('/profile', { state: { friends: true } }) : openLeave())}>
              {alone ? 'Find friends' : 'Leave something for a friend'}
            </button>
          </div>
        )}

        {others.length > 0 && (
          <Group title="Also waiting">
            {others.map(z => {
              const c = choices(z, left.mineOf(z.media.id));
              return (
                <Row key={z.id} z={z} who={`from ${z.friend.username}`} label={`Show ${z.media.title} and what ${z.friend.username} wrote`} onPick={(row, keyboard) => pick(z, row, keyboard)}>
                  <span className="flex gap-2.5">
                    <button type="button" data-answer aria-label={`${c.label}: ${z.media.title}`} onClick={() => answer(z, c.yes)} className={SMALL}>{c.label}</button>
                    <button type="button" aria-label={`${c.no}: ${z.media.title}`} onClick={() => answer(z, 'no')} className={SMALL}>{c.no}</button>
                  </span>
                </Row>
              );
            })}
          </Group>
        )}
        {kept.length > 0 && (
          <Group title="You kept these">
            {kept.map(z => <Row key={z.id} z={z} who={`from ${z.friend.username}`} onOpen={() => open(z)}><End {...keptState(left.mineOf(z.media.id), z.media.type)} /></Row>)}
          </Group>
        )}
        {sent.length > 0 && (
          <Group title="You left these">
            {sent.map(z => <Row key={z.id} z={z} who={`for ${z.friend.username}`} onOpen={() => open(z)}><End {...sentState(z)} /></Row>)}
          </Group>
        )}
      </div>
      {toast}
    </div>
  );
}

function Hero({ ref, z, mine, onOpen, onAnswer }: {
  ref: React.Ref<HTMLElement>;
  z: Left;
  mine: ReturnType<ReturnType<typeof useLeft>['mineOf']>;
  onOpen: () => void;
  onAnswer: (how: Answer) => void;
}) {
  const { media, friend } = z;
  const c = choices(z, mine);
  return (
    <section ref={ref} {...titled({ ...media, mediaId: media.id })} data-tour="left" aria-label={media.title} className="relative z-10 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-9 min-[1181px]:gap-14">
      <button type="button" aria-label={`Open ${media.title}`} onClick={onOpen} className="cursor-pointer rounded-card transition-opacity hover:opacity-90">
        <span data-cover className="block">
          <Cover src={media.cover} alt={media.title} className="aspect-3/4 rounded-card" style={{ height: 'min(400px, calc(100vh - 330px))' }} />
        </span>
      </button>
      <div className="min-w-0">
        <div className="w-fit"><Paper note={z.note}><Face p={friend} size={26} />{friend.username}, {when(z.at)}</Paper></div>
        <h2 className="mb-1.5 mt-5.5 text-[38px] font-bold leading-[1.02] tracking-[-0.03em] [overflow-wrap:anywhere] min-[1181px]:mb-2 min-[1181px]:mt-7.5 min-[1181px]:text-[52px]">
          <span className="line-clamp-3 pb-[.08em]">{media.title}</span>
        </h2>
        <p className="mb-6 flex flex-wrap items-center gap-x-1.5 text-[17px] text-ink/62">
          {[KIND[media.type], media.year].filter(Boolean).join(', ')}.
          {z.rating ? <span className="flex items-center gap-1.5">{friend.username} gave it <Stars n={z.rating} plain /></span> : null}
          {c.done && (
            <span className="flex w-full items-center gap-1.5 pt-1 text-mint">
              You already know this one{mine!.rating ? <>, you gave it <Stars n={mine!.rating} plain /></> : '.'}
            </span>
          )}
        </p>
        <div className="flex flex-wrap gap-2.5">
          <button type="button" onClick={() => onAnswer(c.yes)} className={CORAL}>{c.long}</button>
          {!c.done && <button type="button" onClick={() => onAnswer('known')} className={EDGE}>{KNOWN[media.type]}</button>}
          <button type="button" onClick={() => onAnswer('no')} className={EDGE}>{c.no}</button>
        </div>
      </div>
    </section>
  );
}

const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section aria-label={title} className="mt-12">
    <h2 className={`${HEAD} mb-3`}>{title}</h2>
    {children}
  </section>
);

const End = ({ text, stars, tone }: { text: string; stars?: number; tone: Tone }) => (
  <b className={`flex min-w-37.5 items-center justify-end gap-1.5 whitespace-nowrap text-[15px] ${TONE[tone]}`}>
    {text}{stars ? <Stars n={stars} plain /> : null}
  </b>
);

/** One title in a list. A waiting one goes to the big spot when the row is clicked; the others open. */
function Row({ z, who, label, onOpen, onPick, children }: {
  z: Left;
  who: string;
  label?: string;
  onOpen?: () => void;
  onPick?: (row: HTMLElement, keyboard: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <div
      {...titled({ ...z.media, mediaId: z.media.id })}
      onClick={onPick && (e => (e.target as HTMLElement).closest('button') || onPick(e.currentTarget, false))}
      className={`relative grid grid-cols-[42px_minmax(0,1.1fr)_minmax(0,2fr)_auto] items-center gap-4.5 border-t border-ink/10 py-2.5 text-[16px] ${
        onPick ? 'cursor-pointer before:pointer-events-none before:absolute before:-inset-x-3.5 before:inset-y-0 before:rounded-control before:bg-ink/5 before:opacity-0 before:transition-opacity hover:before:opacity-100' : ''
      }`}
    >
      <button
        type="button"
        data-cover
        aria-label={label ?? `Open ${z.media.title}`}
        onClick={e => (onPick ? onPick(e.currentTarget.parentElement!, e.detail === 0) : onOpen?.())}
        className="relative cursor-pointer rounded-[4px] transition-opacity hover:opacity-85"
      >
        <Cover src={z.media.cover} alt={z.media.title} className="h-14 w-10.5 rounded-[4px]" />
      </button>
      <span className="relative min-w-0">
        <b className="block truncate" title={z.media.title}>{z.media.title}</b>
        <small className="mt-0.5 block truncate text-[14px] font-semibold text-ink/64">{who}</small>
      </span>
      <span className="handwritten relative text-[15px] leading-[1.4] text-ink/72 [overflow-wrap:anywhere]">{z.note && `“${z.note}”`}</span>
      <span className="relative">{children}</span>
    </div>
  );
}
