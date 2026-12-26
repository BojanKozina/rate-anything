/**
 * The add sheet's pictures: one drawing per widget, the same for everyone.
 *
 * They show the shape of each widget, not its data: real widgets at half scale all
 * read as "a cover and some text".
 */
import type { CSSProperties } from 'react';
import type { Kind } from './layout';

const TINT = ['var(--color-games-tint)', 'var(--color-movies-tint)', 'var(--color-books-tint)'];
const wash = (i: number, pct = 34): CSSProperties => ({
  background: `color-mix(in oklab, ${TINT[i % 3]} ${pct}%, var(--color-raised))`
});

/** A cover: tinted by medium, never a real image. */
const Cover = ({ i, className = 'h-full w-12' }: { i: number; className?: string }) => (
  <span className={`block shrink-0 rounded-[3px] ${className}`} style={wash(i)} />
);
/** A line of text, as a bar. */
const Line = ({ w, strong }: { w: string; strong?: boolean }) => (
  <span className={`block h-2 rounded-full ${strong ? 'bg-white/55' : 'bg-white/18'}`} style={{ width: w }} />
);
const Stars = ({ n, size = 9 }: { n: number; size?: number }) => (
  <span className="flex gap-0.5">
    {[0, 1, 2, 3, 4].map(i => (
      <svg key={i} width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        <path
          d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z"
          fill={i < n ? 'var(--color-gold)' : 'rgb(255 255 255 / 0.14)'}
        />
      </svg>
    ))}
  </span>
);
const Pill = ({ w = 'w-14', on }: { w?: string; on?: boolean }) => (
  <span className={`block h-5 rounded-control ${w} ${on ? 'bg-white/80' : 'border border-white/20'}`} />
);

const SKETCH: Record<Kind, () => React.ReactNode> = {
  continue: () => (
    <div className="flex h-full gap-4">
      <Cover i={0} className="h-full w-20" />
      <div className="flex flex-1 flex-col justify-center gap-2">
        <Line w="80%" strong />
        <Line w="45%" />
        <span className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <span className="block h-full w-3/5 rounded-full bg-white/55" />
        </span>
        <span className="mt-1 flex gap-2"><Pill on /><Pill w="w-20" /></span>
      </div>
    </div>
  ),
  year: () => (
    <div className="flex h-full items-end gap-1.5">
      {[3, 5, 2, 6, 4, 7, 5, 8, 6, 4, 7, 9].map((h, i) => (
        <span key={i} className="flex flex-1 flex-col-reverse gap-px">
          <span className="rounded-t-[2px]" style={{ ...wash(i, 60), height: h * 6 }} />
        </span>
      ))}
    </div>
  ),
  friends: () => (
    <div className="flex h-full flex-col justify-center gap-3">
      {[0, 1, 2].map(i => (
        <div key={i} className="flex items-center gap-2.5">
          <span className="size-6 shrink-0 rounded-full bg-white/25" />
          <div className="flex flex-1 flex-col gap-1.5"><Line w={['70%', '55%', '62%'][i]} strong /><Stars n={[5, 4, 3][i]} size={8} /></div>
          <Cover i={i} className="h-8 w-6" />
        </div>
      ))}
    </div>
  ),
  taste: () => (
    <div className="flex h-full items-center gap-5">
      <span className="size-24 shrink-0 rounded-full" style={{ background: 'conic-gradient(var(--color-games-tint) 0 45%, var(--color-movies-tint) 0 75%, var(--color-books-tint) 0)', mask: 'radial-gradient(circle, transparent 52%, #000 53%)' }} />
      <div className="flex flex-1 flex-col gap-2.5">
        {['90%', '60%', '40%'].map((w, i) => (
          <span key={i} className="block h-2 rounded-full" style={{ ...wash(i, 70), width: w }} />
        ))}
      </div>
    </div>
  ),
  ratings: () => (
    <div className="flex h-full flex-col justify-center gap-1.5">
      {[18, 30, 52, 70, 40].map((w, i) => (
        <div key={i} className="flex items-center gap-2">
          <Stars n={5 - i} size={8} />
          <span className="block h-2 rounded-full bg-gold/70" style={{ width: `${w}%` }} />
        </div>
      ))}
    </div>
  ),
  streak: () => (
    <div className="grid h-full grid-flow-col grid-rows-5 gap-[3px]">
      {Array.from({ length: 90 }, (_, i) => {
        const v = (i * 37) % 11;
        return <span key={i} className="rounded-[2px]" style={{ background: v > 7 ? 'rgb(255 255 255 / .7)' : v > 4 ? 'rgb(255 255 255 / .3)' : 'rgb(255 255 255 / .07)' }} />;
      })}
    </div>
  ),
  favs: () => (
    <div className="flex h-full items-center justify-center gap-2.5">
      {[0, 1, 2, 3].map(i => <Cover key={i} i={i} className="h-full w-16" />)}
    </div>
  ),
  otd: () => (
    <div className="flex h-full items-center gap-4">
      <span className="flex h-20 w-18 shrink-0 flex-col overflow-hidden rounded-card border border-white/20">
        <span className="h-4 bg-white/25" />
        <span className="flex flex-1 items-center justify-center text-section font-extrabold text-white/80">12</span>
      </span>
      <div className="flex flex-1 flex-col gap-2"><Line w="50%" /><Line w="85%" strong /><Stars n={4} /></div>
      <Cover i={1} className="h-full w-14" />
    </div>
  ),
  nudge: () => (
    <div className="flex h-full flex-col justify-center gap-3">
      <div className="flex gap-1.5 opacity-60">{[0, 1, 2, 0, 1].map((t, i) => <Cover key={i} i={t} className="h-12 w-9" />)}</div>
      <Line w="70%" strong />
      <span className="flex gap-2"><Pill on /><Pill /></span>
    </div>
  ),
  spin: () => (
    <div className="flex h-full items-center gap-4">
      <div className="relative h-full w-24 shrink-0">
        {[2, 1, 0].map(i => (
          <span key={i} className="absolute inset-y-0 w-16 rounded-[3px] shadow-card" style={{ ...wash(i), left: i * 8, transform: `rotate(${(i - 1) * 7}deg)` }} />
        ))}
      </div>
      <div className="flex flex-1 flex-col gap-2"><Line w="75%" strong /><Line w="45%" /><span className="mt-1 flex gap-2"><Pill w="w-20" /><Pill on /></span></div>
    </div>
  ),
  hot: () => (
    <div className="flex h-full items-center gap-4">
      <Cover i={1} className="h-full w-16" />
      <div className="flex flex-1 flex-col gap-2.5">
        <div className="flex items-center gap-2"><span className="size-4 rounded-full bg-white/30" /><Stars n={1} /></div>
        <div className="flex items-center gap-2"><span className="size-4 rounded-full bg-white/60" /><Stars n={5} /></div>
        <Line w="60%" />
      </div>
    </div>
  ),
  because: () => (
    <div className="flex h-full items-center gap-3">
      <Cover i={0} className="h-full w-16" />
      <svg width="34" height="14" viewBox="0 0 34 14" aria-hidden className="shrink-0 text-white/40">
        <path d="M1 7h30m-6-5 6 5-6 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div className="flex flex-1 gap-2">{[0, 1, 2].map(i => <Cover key={i} i={i} className="h-28 flex-1" />)}</div>
    </div>
  ),
  twin: () => (
    <div className="flex h-full items-center justify-center gap-5">
      <span className="size-16 rounded-full bg-white/25" />
      <span className="flex flex-col items-center gap-1"><span className="text-title font-extrabold text-white/85">92%</span><Line w="56px" /></span>
      <span className="size-16 rounded-full" style={wash(2, 60)} />
    </div>
  ),
  qrate: () => (
    <div className="flex h-full items-center gap-4">
      <Cover i={2} className="h-full w-20" />
      <div className="flex flex-1 flex-col gap-3"><Line w="70%" strong /><Stars n={0} size={20} /><Line w="35%" /></div>
    </div>
  ),
  tvport: () => (
    <div className="flex h-full flex-col justify-between rounded-panel bg-[#241c19] p-3">
      <div className="flex items-center gap-3 rounded-card bg-[#0d0c0e] p-2.5">
        <Cover i={0} className="h-14 w-10" />
        <div className="flex flex-1 flex-col gap-1.5"><Line w="65%" strong /><Line w="40%" /></div>
      </div>
      <div className="flex justify-between px-2">
        {[0, 1, 2, 3].map(i => <span key={i} className="size-7 rounded-full border-2 border-[#1a1411] bg-[#3a2f2a]" />)}
      </div>
    </div>
  ),
  bingo: () => (
    <div className="grid h-full grid-cols-4 grid-rows-4 gap-1.5">
      {Array.from({ length: 16 }, (_, i) => (
        <span
          key={i}
          className={`rounded-[5px] ${i % 5 === 0 ? 'border border-coral bg-coral/20' : i % 3 === 1 ? 'bg-white/15' : 'border border-dashed border-white/15'}`}
        />
      ))}
    </div>
  ),
  loose: () => (
    <div className="flex h-full items-center gap-5">
      {[0, 1, 2].map(i => (
        <div key={i} className="flex flex-1 items-center gap-2.5">
          <Cover i={i} className="h-24 w-16" />
          <div className="flex flex-1 flex-col gap-2"><Line w="60%" /><Line w="90%" strong /><Pill /></div>
        </div>
      ))}
    </div>
  ),
  left: () => (
    <div className="flex h-full items-center gap-4">
      <Cover i={1} className="h-28 w-21" />
      <div className="flex flex-1 flex-col gap-3">
        <span className="flex -rotate-2 flex-col gap-2 rounded-[3px] bg-ink p-3"><i className="h-1.5 w-4/5 rounded bg-ground/40" /><i className="h-1.5 w-1/2 rounded bg-ground/40" /></span>
        <Line w="70%" strong /><Pill />
      </div>
    </div>
  ),
  soon: () => (
    <div className="flex h-full flex-col justify-center gap-3">
      {['21', '40', '63'].map((n, i) => (
        <div key={n} className="flex items-center gap-3">
          <Cover i={i} className="h-14 w-10" />
          <div className="flex flex-1 flex-col gap-2"><Line w="70%" strong /><Line w="40%" /></div>
          <b className="text-[20px] text-ink/80">{n}</b>
        </div>
      ))}
    </div>
  ),
  addsh: () => (
    <div className="flex h-full items-center gap-3">
      {[4, 5, 3].map((n, i) => (
        <div key={i} className="flex flex-1 flex-col items-center gap-2"><Cover i={i} className="aspect-3/2 w-full" /><Stars n={n} /></div>
      ))}
    </div>
  )
};

/** What the sheet shows for a widget; drawn at the card's size, no data read. */
export function Preview({ kind }: { kind: Kind }) {
  return (
    <div className="h-full w-full border border-white/9 bg-panel p-5 pb-10">
      {SKETCH[kind]()}
    </div>
  );
}
