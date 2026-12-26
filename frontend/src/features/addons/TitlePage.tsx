import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { MENU } from '@/components/controls';
import { ChevronDown, Heart } from '@/components/icons';
import { closeOnFocusOut, useMenu } from '@/components/overlay';
import { StarPicker } from '@/components/stars';
import { CORAL, EDGE, Expandable, Fact, HEAD, Shell, titleSize } from '@/features/media/parts';
import { Toast } from '@/features/notifications/parts';
import { getPreviousRoute } from '@/lib/lastRoute';
import { NOTE_MAX, NOTHING, SHINES, TITLE_MAX, isTyped, worthSaving } from './contract';
import type { Addon, Hit, Item, Mine, Page, Version } from './contract';
import { DayPicker } from './DayPicker';
import { Foil } from './Foil';
import { Gallery } from './Gallery';
import { figuresOf } from './home';
import { Rated } from './Room';
import { FriendsHere } from './Shared';
import { SAY_MS, WithAddon, tintOf, useSaying } from './parts';
import { usePulse } from '@/components/pulse';
import { Picture, kept } from './pictures';
import { openTitle, trouble } from './runner';
import { dropItem, itemsOf, saveItems, useStored } from './store';
import type { Installed } from './store';
import TypedDialog from './TypedDialog';

/** One page for every title of every add-on: it sends what it knows, this draws it. */
export default function TitlePage() {
  const { item = '' } = useParams();
  return <WithAddon>{row => <Title key={`${row.addon.id}/${item}`} row={row} id={item} />}</WithAddon>;
}

const EMPTY: Omit<Page, 'title'> = { subtitle: '', picture: null, url: null, facts: [], tags: [], sections: [], lists: [], gallery: [], credit: '' };

function Title({ row, id }: { row: Installed; id: string }) {
  const { addon } = row;
  const navigate = useNavigate();
  const { state } = useLocation() as { state: { hit?: Hit; from?: string } | null };
  const { data: items } = useStored(() => itemsOf(row), addon.id);
  const saved = items?.find(i => i.id === id);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);
  const [editing, setEditing] = useState(false);
  /** A version being looked at, not saved. */
  const [look, setLook] = useState<Version | null>(null);
  const { say, setSay, fail } = useSaying();
  const typed = isTyped(id);
  const { code } = row;

  useEffect(() => {
    if (typed) return;
    let live = true;
    setError('');
    openTitle({ addon, code }, id).then(
      p => { if (live) setPage(p); },
      e => { if (live) setError(trouble(e, addon)); }
    );
    return () => { live = false; };
    // by what the add-on is, not by which copy of it was read last
  }, [addon.id, code, id, typed, round]); // eslint-disable-line react-hooks/exhaustive-deps

  // whatever is known so far: the full page, else what was saved, else the search result it was opened from
  const hit = state?.hit?.id === id ? state.hit : null;
  const now: Page | null = page ?? (saved ? { ...EMPTY, ...saved } : hit ? { ...EMPTY, ...hit } : null);
  const mine: Mine = saved ?? NOTHING;
  const heart = usePulse(mine.fav);
  const back = () => (getPreviousRoute() ? navigate(-1) : navigate(`/addons/${addon.id}`));

  // changes made faster than they are saved must each build on the one before
  const latest = useRef<Item | null>(null);
  useEffect(() => { latest.current = saved ?? null; }, [saved]);

  const change = async (patch: Partial<Mine>) => {
    if (!now || !items) return;
    const before = latest.current;
    const { title, subtitle, picture, url, facts } = now;
    const next: Item = { id, title, subtitle, picture, url, facts, ...NOTHING, added: Date.now(), ...before, ...(page && { title, subtitle, picture, url, facts }), ...patch, at: Date.now() };
    try {
      // taking the last thing away takes it off the shelf, except one that exists nowhere else
      if (!worthSaving(next) && !typed) {
        latest.current = null;
        await dropItem(addon.id, id);
      } else {
        latest.current = next;
        await saveItems(addon.id, [next]);
      }
    } catch (e) {
      latest.current = before;
      fail(e);
    }
  };
  const remove = async () => {
    if (!saved) return;
    try {
      await dropItem(addon.id, id);
      setSay({ text: `${saved.title} is off your shelf`, undo: () => { setSay(null); void saveItems(addon.id, [{ ...saved, at: Date.now() }]).catch(fail); } });
    } catch (e) { fail(e); }
  };

  const versions = (now?.lists ?? []).flatMap(l => (l.versions === null ? [] : l.rows.map(r => ({ ...versionOf(r), kind: r.text, status: l.versions }))));
  /** One for each look, under the shortest name that has it. */
  const kinds = [null, ...SHINES].flatMap(s => versions.filter(v => v.shine === s && v.kind).sort((a, b) => a.kind.length - b.kind.length)[0] ?? []);
  const looks = look ?? mine.version;
  const own = (v: Version, status: number | null) => {
    const off = mine.version?.name === v.name;
    setLook(null);
    void change(off ? { version: null } : { version: { name: v.name, shine: v.shine }, status });
  };

  const wide = addon.shape === 'wide';
  const { figures, rest: facts } = figuresOf(now?.facts ?? []);
  return (
    <Shell cover={now ? kept(addon, now.picture) : undefined} tint={tintOf(addon)} dot={addon.color ?? 'var(--color-coral)'} to={state?.from ?? addon.name} onBack={back}
           className={wide ? '[--col:min(36vw,480px)]! max-[1180px]:[--col:300px]!' : ''}>
      {!now ? (
        <div className="flex min-h-75 flex-col items-start justify-center gap-4">
          {error || (typed && items) ? (
            <>
              <p role="alert" className="max-w-[60ch] text-[20px] font-bold">{typed ? 'This title isn’t on your shelf any more.' : error}</p>
              {!typed && <button type="button" onClick={() => setRound(r => r + 1)} className={CORAL}>Try again</button>}
            </>
          ) : <p role="status" className="text-[20px] font-bold text-ink/72">Opening…</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-[var(--gap)]">
          <div className="md-cols relative z-20">
            <div><Foil key={looks?.shine} addon={addon} picture={now.picture} shine={looks?.shine}><Picture big addon={addon} src={now.picture} className="ring-1 ring-ink/13" /></Foil></div>
            <div className="flex min-w-0 flex-col">
              <div className="flex h-[calc(var(--band)-var(--top))] flex-col justify-end gap-3.5 pb-8.5 max-[1180px]:pb-6.5">
                <span className="text-[16px] font-bold text-ink/85">{addon.name}{typed ? ', typed in by you' : ''}</span>
                <h1 title={now.title} className="line-clamp-4 shrink-0 pb-[.08em] font-bold leading-[1.04] tracking-[-0.035em] [overflow-wrap:anywhere]"
                    style={{ fontSize: `min(${titleSize(now.title.length)}px, var(${now.title.length > 64 ? '--h1-long' : '--h1'}))` }}>
                  {now.title}
                </h1>
                {now.subtitle && <p className="line-clamp-2 max-w-200 shrink-0 text-[20px] leading-[1.4] text-ink/90">{now.subtitle}</p>}
              </div>

              <div className="flex flex-wrap items-center gap-3.5 pb-[18px] pt-6.5">
                {addon.statuses.length > 0 && <StatusMenu addon={addon} value={mine.status} onPick={status => void change({ status })} />}
                <StarPicker label="Your rating" value={mine.rating} size={36} gap={10} box="h-12" onPick={n => void change({ rating: n === mine.rating ? 0 : n })} />
                <b className="min-w-7.5 text-[20px] tabular-nums text-gold">{mine.rating || ''}</b>
                <button type="button" aria-pressed={mine.fav} aria-label={mine.fav ? 'Remove from favourites' : 'Add to favourites'} onClick={() => { heart.beat(); void change({ fav: !mine.fav }); }}
                        className={`${EDGE} hover:[&_svg]:text-coral ${mine.fav ? '!border-coral bg-[#4a2224] text-[#ffb3b3]' : ''}`}>
                  <span ref={heart.ref} className="block"><Heart size={18} on={heart.shown} className={heart.shown ? 'text-coral' : ''} /></span>
                  {mine.fav ? 'Favourite' : 'Add to favourites'}
                </button>
                <DayPicker value={mine.day} onPick={day => void change({ day })} />
                {saved && <button type="button" onClick={() => void remove()} className={EDGE}>Remove from shelf</button>}
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px] font-bold">
                {now.url && <a href={now.url} target="_blank" rel="noopener noreferrer" className="underline decoration-ink/35 underline-offset-4 hover:decoration-ink">See it on {new URL(now.url).hostname.replace(/^www\./, '')}</a>}
                {typed && saved && <button type="button" onClick={() => setEditing(true)} className="cursor-pointer text-ink/72 hover:text-ink">Edit details</button>}
              </div>
              {kinds.some(k => k.shine) && (
                <div role="group" aria-label="See it as" className="mt-5 flex flex-wrap gap-x-5 gap-y-1.5 text-[15px]">
                  <span className="text-ink/72">See it as</span>
                  {kinds.map(k => (
                    <button key={k.kind} type="button" aria-pressed={(looks?.shine ?? null) === k.shine} onClick={() => setLook({ name: k.name, shine: k.shine })}
                            className="cursor-pointer font-bold text-ink/72 decoration-coral decoration-2 underline-offset-6 transition-colors hover:text-ink aria-pressed:text-ink aria-pressed:underline">{k.shine ? k.kind : 'No shine'}</button>
                  ))}
                </div>
              )}
              {error && (
                <p role="alert" className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px] text-coral-soft">
                  {error}
                  <button type="button" onClick={() => setRound(r => r + 1)} className="cursor-pointer font-bold text-ink underline underline-offset-4">Try again</button>
                </p>
              )}
              {now.tags.length > 0 && <p className="mt-5 text-[15px] font-bold leading-[1.6] text-ink/72">{now.tags.join(', ')}</p>}
            </div>
          </div>

          {figures.length > 0 && <Figures list={figures} />}
          {now.lists.filter(isTiles).map((l, i) => (
            <Tiles key={i} addon={addon} {...l} saved={items ?? []}
                   onOpen={r => navigate(`/addons/${addon.id}/t/${encodeURIComponent(r.id)}`, { state: { from: now.title, hit: { id: r.id, title: r.title, subtitle: r.meta, picture: r.picture } } })} />
          ))}
          {now.gallery.length > 0 && <Gallery addon={addon} list={now.gallery} />}

          <div className={facts.length || now.sections.length ? 'grid grid-cols-[minmax(0,1fr)_minmax(280px,400px)] gap-[var(--gap)]' : 'max-w-170'}>
            <div className="flex min-w-0 flex-col gap-9">
              {now.sections.map((s, i) => (
                <section key={i}>
                  <h2 className={`${HEAD} mb-3.5`}>{s.title}</h2>
                  <Expandable lines={14} className="whitespace-pre-line text-pretty text-[16px] leading-[1.6] text-ink/82 [overflow-wrap:anywhere]">{s.text}</Expandable>
                </section>
              ))}
              {!page && !error && !typed && <div aria-busy="true" aria-label="Loading the rest" className="md-lines h-45" />}
              {(typed || !now.sections.length) && facts.length > 0 && <Facts list={facts} />}
              {now.lists.filter(l => !isTiles(l)).map((l, i) => <Rows key={i} {...l} mine={mine.version?.name} onOwn={r => own(versionOf(r), l.versions)} onFind={find => navigate(`/addons/${addon.id}`, { state: { find } })} onOpen={r => navigate(`/addons/${addon.id}/t/${encodeURIComponent(r.id)}`, { state: { from: now.title } })} />)}
            </div>
            <div className="flex min-w-0 flex-col gap-9">
              <Note value={mine.note} onSave={async note => { await change({ note }); }} />
              {!typed && <FriendsHere addon={addon} item={id} />}
              {!typed && now.sections.length > 0 && facts.length > 0 && <Facts list={facts} />}
            </div>
          </div>

          <p className="text-[14px] leading-[1.6] text-ink/62 [overflow-wrap:anywhere]">
            {now.credit && <>{now.credit}{' '}</>}
            <button type="button" onClick={() => navigate(`/addons/${addon.id}/about`)} className="cursor-pointer font-bold underline underline-offset-4 hover:text-ink">About this add-on</button>
          </p>
        </div>
      )}

      {editing && saved && (
        <TypedDialog addon={addon} item={saved} onClose={() => setEditing(false)} onSave={async (title, list) => {
          await saveItems(addon.id, [{ ...saved, title: title.slice(0, TITLE_MAX), facts: list, at: Date.now() }]);
          setEditing(false);
        }} />
      )}
      {say && <Toast text={say.text} onUndo={say.undo} ms={SAY_MS} onClose={() => setSay(null)} />}
    </Shell>
  );
}

const Facts = ({ list }: { list: Page['facts'] }) => (
  <section>
    <h2 className={`${HEAD} mb-3.5`}>Details</h2>
    <dl className="grid grid-cols-[minmax(84px,auto)_minmax(0,1fr)] gap-x-5 gap-y-3 text-[15px] [overflow-wrap:anywhere]">
      {list.map((f, i) => <Fact key={i} label={f.label}>{f.value}</Fact>)}
    </dl>
  </section>
);

/** An add-on's numbers, the way a card or a stat block prints them. */
const Figures = ({ list }: { list: ReturnType<typeof figuresOf>['figures'] }) => (
  <dl aria-label="Numbers" className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-x-6 gap-y-6 border-y border-ink/14 py-6.5">
    {list.map((f, i) => (
      <div key={i} className="flex min-w-0 flex-col-reverse justify-end">
        <dt className="mt-1 text-[15px] text-ink/72 [overflow-wrap:anywhere]">{f.label}</dt>
        <dd className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <b className="whitespace-nowrap text-[34px] font-extrabold leading-[1.05] tracking-[-0.03em]">{f.big}</b>
          {f.small && <span className="text-[16px] font-bold text-ink/72">{f.small}</span>}
        </dd>
      </div>
    ))}
  </dl>
);

const FEW = 8;
type Row = Page['lists'][number]['rows'][number];
const versionOf = (r: Row): Version => ({ name: [r.title, r.meta, r.text].filter(Boolean).join(', '), shine: r.shine });

/** Rows that lead to pages of their own and have a picture are shown by it. */
const isTiles = (l: Page['lists'][number]) => l.versions === null && l.rows.some(r => r.picture) && l.rows.every(r => r.id);

/** Other titles that belong with this one, each with what you made of it. */
function Tiles({ addon, title, rows, saved, onOpen }: Page['lists'][number] & { addon: Addon; saved: Item[]; onOpen: (r: Row) => void }) {
  return (
    <section>
      <h2 className={`${HEAD} mb-3.5`}>{title} <span className="text-ink/62">{rows.length}</span></h2>
      <div className={`grid gap-x-3.5 gap-y-6 ${addon.shape === 'wide' ? 'grid-cols-[repeat(auto-fill,minmax(230px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(150px,1fr))]'}`}>
        {rows.map((r, i) => {
          const own = saved.find(s => s.id === r.id);
          return (
            <button key={i} type="button" onClick={() => onOpen(r)} title={r.title} className="group min-w-0 cursor-pointer text-left">
              <span className="block transition-transform duration-200 motion-safe:group-hover:-translate-y-1"><Foil addon={addon} picture={r.picture} shine={r.shine}><Picture addon={addon} src={r.picture} name={r.title} /></Foil></span>
              <b className="mt-2.5 block truncate text-[17px] leading-[1.3]">{r.title}</b>
              <span className="block truncate text-[15px] text-ink/72">{[r.meta, r.text].filter(Boolean).join(', ')}</span>
              {own && <span className="mt-1.5 flex items-center gap-2.5"><Rated item={own} />{own.status !== null && <span className="truncate text-meta text-ink/72">{addon.statuses[own.status]}</span>}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Rows({ title, rows, versions, mine, onOwn, onFind, onOpen }: Page['lists'][number] & { mine?: string; onOwn: (r: Row) => void; onFind: (find: string) => void; onOpen: (r: Row) => void }) {
  const [all, setAll] = useState(false);
  return (
    <section>
      <h2 className={`${HEAD} mb-2`}>{title} <span className="text-ink/62">{rows.length}</span></h2>
      <ul>
        {(all ? rows : rows.slice(0, FEW)).map((r, i) => (
          <li key={i} className="border-t border-ink/10 py-3.5 [overflow-wrap:anywhere]">
            <span className="flex items-baseline justify-between gap-5">
              {r.id || r.find ? (
                <button type="button" onClick={() => (r.id ? onOpen(r) : onFind(r.find))} className="cursor-pointer text-left text-[16px] font-bold underline decoration-ink/35 underline-offset-4 hover:decoration-ink">{r.title}</button>
              ) : <b className="text-[16px]">{r.title}</b>}
              {r.meta && <span className="shrink-0 text-[14px] text-ink/62">{r.meta}</span>}
            </span>
            {(r.text || versions !== null) && (
              <div className="mt-1 flex items-baseline justify-between gap-5">
                <p className="whitespace-pre-line text-[15px] leading-[1.55] text-ink/82">{r.text}</p>
                {versions !== null && (
                  <button type="button" aria-pressed={mine === versionOf(r).name} onClick={() => onOwn(r)} className="shrink-0 cursor-pointer text-[14px] font-bold text-ink/72 transition-colors hover:text-ink aria-pressed:text-mint">
                    {mine === versionOf(r).name ? 'Yours' : 'This is mine'}
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {rows.length > FEW && <button type="button" onClick={() => setAll(a => !a)} className={`${EDGE} mt-2`}>{all ? 'Show less' : `Show all ${rows.length}`}</button>}
    </section>
  );
}

function StatusMenu({ addon, value, onPick }: { addon: Addon; value: number | null; onPick: (v: number) => void }) {
  const [open, setOpen] = useState(false);
  const { trigger, menu, onKeyDown } = useMenu(open, () => setOpen(false));
  return (
    <div className="relative" onBlur={closeOnFocusOut(() => open && setOpen(false))}>
      <button ref={trigger} type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)} className={value === null ? CORAL : EDGE}>
        {value === null ? 'Set status' : addon.statuses[value]}
        <ChevronDown size={14} className={open ? 'rotate-180' : ''} />
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label="Status" onKeyDown={onKeyDown} className={`${MENU} left-0 top-11.5 min-w-48`}>
          {addon.statuses.map((label, v) => (
            <button key={v} type="button" role="menuitemradio" aria-checked={v === value} data-current={v === value} onClick={() => { setOpen(false); onPick(v); }}
                    className={`flex h-9.5 cursor-pointer items-center whitespace-nowrap rounded-control px-2.5 text-left text-body font-semibold hover:bg-white/8 ${v === value ? 'bg-white/12' : ''}`}>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Note({ value, onSave }: { value: string; onSave: (v: string) => Promise<void> }) {
  const [text, setText] = useState(value);
  // what is saved can change under it (loaded, taken off the shelf, undone); something being typed stays
  const [was, setWas] = useState(value);
  if (value !== was) {
    setWas(value);
    if (text.trim() === was) setText(value);
  }
  const changed = text.trim() !== value;
  return (
    <section>
      <h2 className={`${HEAD} mb-3.5`}><label htmlFor="addon-note">Your note</label></h2>
      <textarea id="addon-note" value={text} maxLength={NOTE_MAX} rows={4} onChange={e => setText(e.target.value)} placeholder="Only you see this"
                className="block w-full resize-y rounded-control border border-ink/20 bg-sunk px-[13px] py-2.5 text-[15px] leading-[1.5] text-ink outline-none! placeholder:text-ink/50 focus:border-coral" />
      <div className="mt-2.5 flex min-h-10 items-center justify-between gap-3">
        <span className="text-[14px] tabular-nums text-ink/62">{text.length > NOTE_MAX - 200 ? `${NOTE_MAX - text.length} left` : ''}</span>
        {changed && <button type="button" onClick={() => void onSave(text.trim())} className={CORAL}>Save note</button>}
      </div>
    </section>
  );
}
