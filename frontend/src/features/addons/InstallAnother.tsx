import { useEffect, useRef, useState } from 'react';
import { errText } from '@/features/library/api';
import { CORAL, EDGE } from '@/features/media/parts';
import { shade } from './home';
import { BADGE, BadgeTag, reaches } from './parts';
import { MAKE_ONE, fromFiles, fromLink, install, parseLink, showcaseOf } from './registry';
import type { Offer } from './registry';
import { Wall } from './Wall';

/** The rows and what is below them share one edge. */
export const SIDE = 'clamp(40px, 11vw, 210px)';
export const BIG = 'h-11! px-5.5! text-[15px]!';
const KINDS = /\.(json|js|png|jpe?g|webp)$/i;

/** The files that were dropped, and those in a dropped folder and the folders in it. */
async function dropped(items: DataTransferItemList): Promise<File[]> {
  const inside = async (e: FileSystemEntry, depth: number): Promise<File[]> => {
    if (e.isFile) return KINDS.test(e.name) ? [await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no))] : [];
    if (depth === 2 || /^(\.|node_modules$)/.test(e.name)) return [];
    // shortcut: the first 100 things in a folder, read on if add-ons ever need more
    const all = await new Promise<FileSystemEntry[]>((ok, no) => (e as FileSystemDirectoryEntry).createReader().readEntries(ok, no));
    // its own files first: an addon.json further down is not the one
    return (await Promise.all(all.sort((a, b) => Number(b.isFile) - Number(a.isFile)).map(x => inside(x, depth + 1)))).flat();
  };
  // all of them at once: the list is empty again after the first wait
  return (await Promise.all([...items].flatMap(i => i.webkitGetAsEntry() ?? []).map(e => inside(e, 0)))).flat();
}
const holdsFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const glide = (el: Element | null | undefined, block: ScrollLogicalPosition) => el?.scrollIntoView({ block, behavior: calm() ? 'auto' : 'smooth' });

/** Looks first and installs second: what it is and what it can reach come before the button. */
export function InstallAnother({ has, onDone }: { has: (id: string) => boolean; onDone: (o: Offer) => void }) {
  const [text, setText] = useState('');
  const [offer, setOffer] = useState<Offer | null>(null);
  const [error, setError] = useState<{ of: 'files' | 'link' | 'install'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLElement>(null);
  const yes = useRef<HTMLButtonElement>(null);

  const run = async (of: 'files' | 'link' | 'install', work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await work(); } catch (e) { setError({ of, text: errText(e, 'That didn’t work. Try again.') }); }
    setBusy(false);
  };
  const take = (files: () => Promise<File[]>) => {
    glide(box.current, 'start');
    void run('files', async () => { setOffer(null); setOffer(await fromFiles(await files())); });
  };
  useEffect(() => { if (offer) { yes.current?.focus({ preventScroll: true }); glide(yes.current, 'center'); } }, [offer]);

  // anywhere on the window will do
  const drop = useRef(take);
  useEffect(() => { drop.current = take; });
  useEffect(() => {
    const on = (e: DragEvent) => { if (holdsFiles(e)) { e.preventDefault(); setOver(true); } };
    const off = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const down = (e: DragEvent) => {
      setOver(false);
      if (!holdsFiles(e)) return;
      e.preventDefault();
      const files = dropped(e.dataTransfer!.items);
      files.catch(() => {}); // `take` says what went wrong
      drop.current(() => files);
    };
    window.addEventListener('dragover', on);
    window.addEventListener('dragleave', off);
    window.addEventListener('drop', down);
    return () => { window.removeEventListener('dragover', on); window.removeEventListener('dragleave', off); window.removeEventListener('drop', down); };
  }, []);

  const wrong = (of: string) => error?.of === of && <p role="alert" className="mt-1.5 text-[16px] font-semibold leading-[1.45] text-[#ffb4a8]">{error.text}</p>;
  return (
    <>
      <section ref={box} id="install-another" className="scroll-mt-0 px-(--x) pt-12 min-[1101px]:pt-16">
        <h2 className="text-[36px] font-extrabold leading-[1.1] tracking-[-0.03em]">Install another one</h2>
        <p className="mt-2.5 text-[17px] leading-[1.5] text-ink/82">
          For an add-on that isn’t on the list.{' '}
          <a href={MAKE_ONE} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline decoration-ink/40 underline-offset-4 hover:decoration-ink">See how to make your own</a>
        </p>
        {!offer && (
          <>
            {error?.of === 'files' && <div className="mt-4">{wrong('files')}</div>}
            <div className="mt-7 grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-start gap-[clamp(32px,5vw,88px)] min-[1101px]:items-center">
              <button type="button" disabled={busy} onClick={() => picker.current?.click()}
                      className="group/folder flex w-full cursor-pointer flex-col items-start gap-3.5 rounded-panel bg-panel px-6 py-5.5 text-left transition-colors hover:bg-raised min-[1101px]:min-h-52 min-[1101px]:flex-row min-[1101px]:items-center min-[1101px]:gap-7.5 min-[1101px]:px-7">
                <Folder className="h-[102px] w-[120px] min-[1101px]:h-[150px] min-[1101px]:w-[176px]" />
                <span>
                  <b className="block text-balance text-[22px] font-extrabold leading-[1.25] tracking-[-0.015em]">Drag its folder onto this page</b>
                  <span className="mt-1.5 block text-[16px] leading-[1.45] text-ink/82">Or <b className="text-ink underline decoration-ink/50 underline-offset-4">choose its files</b>. It needs an addon.json, and an addon.js if it can search.</span>
                </span>
              </button>
              <input ref={picker} type="file" multiple accept=".json,.js,.png,.jpg,.jpeg,.webp" hidden aria-label="addon.json, addon.js and its pictures" onChange={e => {
                const files = [...(e.target.files ?? [])];
                e.target.value = '';
                if (files.length) take(async () => files);
              }} />
              <form onSubmit={e => { e.preventDefault(); if (parseLink(text)) void run('link', async () => setOffer(await fromLink(text))); }}>
                <label htmlFor="addon-link" className="block text-[22px] font-extrabold leading-[1.25] tracking-[-0.015em]">Or paste its GitHub link</label>
                {wrong('link') || <p className="mt-1.5 text-[16px] leading-[1.45] text-ink/82">We look it up and show you what it is before you install it.</p>}
                <div className="mt-4 flex h-13 items-center gap-3 rounded-card border border-line bg-raised pl-4 pr-1.75 focus-within:border-coral">
                  <input ref={field} id="addon-link" value={text} maxLength={300} spellCheck={false} autoComplete="off" placeholder="https://github.com/someone/their-addon"
                         onChange={e => { setText(e.target.value); setError(null); }}
                         className="h-full min-w-0 flex-1 text-ellipsis bg-transparent text-[16px] font-semibold text-ink outline-none! placeholder:font-normal placeholder:text-ink/60" />
                  <button type="submit" disabled={busy || !parseLink(text)} className={parseLink(text) ? CORAL : 'h-9.5 shrink-0 px-4 text-[14px] font-bold text-ink/50'}>{busy ? 'Looking…' : 'Look it up'}</button>
                </div>
              </form>
            </div>
          </>
        )}
      </section>

      {offer && (
        <section aria-label={`Found: ${offer.addon.name}`} style={{ '--row': `rgb(${shade(offer.addon.color).join(' ')})` } as React.CSSProperties}
                 className="group/row relative mt-14 flex min-h-[300px] items-center overflow-hidden bg-(--row) py-8.5">
          <div className="relative z-2 w-[56vw] pl-(--x) min-[1101px]:w-[50vw]">
            <h3 className="text-[clamp(36px,3.3vw,50px)] font-extrabold leading-[1.05] tracking-[-0.035em] [overflow-wrap:break-word]">{offer.addon.name}</h3>
            <p className="mt-2 max-w-[29em] text-[16px] leading-[1.45] text-ink/90 min-[1101px]:text-[17px]"><span className="mr-2.5"><BadgeTag badge={offer.badge} /></span>{offer.addon.about}</p>
            <p className="mt-2 max-w-[31em] text-[16px] leading-[1.45] text-ink/90 [overflow-wrap:anywhere]">
              {BADGE[offer.badge][1]}. {reaches(offer.addon)}.{has(offer.addon.id) && ' You have it already: this one takes its place, and your ratings stay.'}
            </p>
            {wrong('install')}
            <div className="mt-5 flex gap-2.5">
              <button ref={yes} type="button" disabled={busy} className={`${CORAL} ${BIG}`} onClick={() => void run('install', async () => { await install(offer); setText(''); setOffer(null); onDone(offer); })}>{busy ? 'Installing…' : 'Install'}</button>
              <button type="button" disabled={busy} className={`${EDGE} ${BIG}`} onClick={() => { setOffer(null); setError(null); setTimeout(() => field.current?.focus({ preventScroll: true })); }}>Not now</button>
            </div>
          </div>
          <Wall addon={offer.addon} pictures={showcaseOf(offer).concat(offer.addon.groups.flatMap(g => g.picture ?? []))} />
        </section>
      )}

      {over && (
        <div role="status" className="group/folder pointer-events-none fixed inset-0 z-70 flex flex-col items-center justify-center border-3 border-coral bg-ground" data-open>
          <Folder className="h-[210px] w-[246px]" />
          <b className="mt-6.5 text-[44px] font-extrabold leading-[1.1] tracking-[-0.035em]">Let go to check it</b>
          <p className="mt-2 text-[17px] text-ink/82">Nothing is installed until you say so.</p>
        </div>
      )}
    </>
  );
}

const PAPER = 'origin-bottom transition-transform duration-300 ease-[cubic-bezier(.22,.9,.24,1)] [transform-box:fill-box] motion-reduce:transition-none';
/** The two files stick out a little further when it is pointed at. */
const Folder = ({ className }: { className: string }) => (
  <svg aria-hidden viewBox="0 0 176 150" className={`shrink-0 overflow-visible ${className}`}>
    <path d="M12 44a8 8 0 0 1 8-8h38l14 16h84a8 8 0 0 1 8 8v78a8 8 0 0 1-8 8H20a8 8 0 0 1-8-8z" fill="#a8773a" />
    {([['addon.json', 26, 14, -7, 'group-hover/folder:[transform:translate(-5px,-9px)_rotate(-4deg)] group-data-open/folder:[transform:translate(-5px,-9px)_rotate(-4deg)]'],
      ['addon.js', 86, 16, 7, 'group-hover/folder:[transform:translate(6px,-12px)_rotate(4deg)] group-data-open/folder:[transform:translate(6px,-12px)_rotate(4deg)]']] as const).map(([name, x, y, turn, move]) => (
      <g key={name} className={`${PAPER} ${move}`}>
        <g transform={`rotate(${turn} ${x + 31} ${y + 80})`}>
          <rect x={x} y={y} width="62" height="80" rx="6" fill="var(--color-ink)" />
          <text x={x + 31} y={y + 19} textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--color-ground)">{name}</text>
          <path d={`M${x + 12} ${y + 34}h38M${x + 12} ${y + 46}h26`} stroke="#b9afa8" strokeWidth="4" strokeLinecap="round" />
        </g>
      </g>
    ))}
    <path d="M6 78a7 7 0 0 1 7-8h150a7 7 0 0 1 7 8l-7 60a8 8 0 0 1-8 7H21a8 8 0 0 1-8-7z" fill="#d9a24b" />
  </svg>
);
