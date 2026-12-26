import { useNavigate } from 'react-router';
import { Stars } from '@/components/stars';
import { useSay } from '@/features/left/parts';
import { errText } from '@/features/library/api';
import { EmptyState, Pad, Picker, SMALL, Title, useWidth } from '@/features/home/widgets/shell';
import type { TvPortProps } from '@/features/home/widgets/tvport';
import { count, one, shade, tintUp } from './home';
import { NOT_SAVED } from './parts';
import { Picture } from './pictures';
import { installed, itemsOf, setInstalled, useStored } from './store';

const RATIO = { portrait: 11 / 16, square: 1, wide: 1.5 };
const GAP = 12;

/** The newest titles of the one add-on someone chose for this spot. */
export function ShelfWidget({ addon: id, onPatch, h }: TvPortProps) {
  const navigate = useNavigate();
  const { say, toast } = useSay();
  const { data, failed, retry } = useStored(installed, 'installed');
  const row = data?.find(r => r.addon.id === id);
  const on = data?.filter(r => r.on && r.off === null) ?? [];
  const here = on.find(r => r === row);
  const items = useStored(async () => (here ? itemsOf(here) : []), `widget:${id}:${here?.addon.id}`);
  const [box, width] = useWidth();
  const pick = (addon?: string) => onPatch?.({ addon });

  if (failed) return <Pad><EmptyState title="Couldn’t open your add-ons" action={{ label: 'Try again', onClick: retry }}>They are still on this computer.</EmptyState></Pad>;
  if (!data) return <div aria-busy="true" />;

  const plain = (body: React.ReactNode) => (
    <Pad className="!gap-2 !pb-4 !pt-3"><div className="flex min-h-7 shrink-0 items-center"><Title>Add-on shelf</Title></div>{body}{toast}</Pad>
  );
  if (id && !here) {
    const back = row && !row.on ? { label: 'Put it back', onClick: () => void setInstalled({ ...row, on: true }).catch(e => say({ text: errText(e, NOT_SAVED) })) }
      : row ? undefined : { label: 'See it', onClick: () => navigate(`/addons/${id}`) };
    return plain(
      <EmptyState title={!row ? 'That add-on isn’t on this computer' : `${row.addon.name} was ${row.on ? 'switched off' : 'removed'}`}
                  action={{ label: 'Pick another', onClick: () => pick() }} other={back}>
        {row && !row.on ? 'Pick another add-on for this spot, or put it back with everything you rated.' : 'Pick another add-on for this spot.'}
      </EmptyState>
    );
  }
  if (!here) {
    return plain(!on.length ? (
      <EmptyState title="No add-ons yet" action={{ label: 'See add-ons', onClick: () => navigate('/addons') }}>Add-ons let you rate cars, cards, monsters and more.</EmptyState>
    ) : (
      <div className="my-auto flex min-h-0 flex-col gap-3">
        <b className="text-[20px] leading-[1.1] tracking-[-0.025em]">Which shelf goes here?</b>
        <div className="flex flex-wrap gap-2 overflow-y-auto scrollbar-thin">
          {on.map(({ addon }) => (
            <button key={addon.id} type="button" onClick={() => pick(addon.id)} className={`${SMALL} flex items-center gap-2`}>
              <i className="size-2.5 rounded-[3px]" style={{ background: tintUp(addon.color) }} />{addon.name}
            </button>
          ))}
        </div>
      </div>
    ));
  }

  const { addon } = here;
  const ratio = RATIO[addon.shape];
  const tall = h === 1 ? 88 : 122;
  // as many as fit whole, then a little bigger or smaller so the row ends at the edge
  const n = Math.max(1, Math.round((width + GAP) / (tall * ratio + GAP)));
  const wide = Math.min((tall + 7) * ratio, (width - (n - 1) * GAP) / n);
  const shelf = items.data && [...items.data].sort((a, b) => b.added - a.added);
  return (
    <div className="h-full" style={{ background: `rgb(${shade(addon.color).join()})` }}>
      <Pad className="!gap-2 !pb-4 !pt-3">
        <div className="-mr-1.5 flex min-h-7 shrink-0 items-center gap-1.5">
          <Title><button type="button" onClick={() => navigate(`/addons/${addon.id}`)} className="no-drag cursor-pointer text-ink hover:underline">{addon.name}</button></Title>
          {on.length > 1 && <Picker value={addon.id} onPick={pick} label="Choose the add-on" choices={on.map(r => ({ value: r.addon.id, label: r.addon.name, short: 'Change', dot: tintUp(r.addon.color) }))} />}
        </div>
        {shelf?.length ? (
          <div ref={box} className="flex min-h-0 flex-1 flex-wrap content-start gap-y-2 overflow-hidden" style={{ columnGap: GAP }}>
            {width > 0 && shelf.slice(0, n * h).map(i => (
              <button key={i.id} type="button" title={i.title} aria-label={`${i.title}${i.rating ? `, ${i.rating} of 5 stars` : ''}`} style={{ width: wide }}
                      onClick={() => navigate(`/addons/${addon.id}/t/${encodeURIComponent(i.id)}`, { state: { from: 'home' } })}
                      className="no-drag flex cursor-pointer flex-col items-center gap-1.5 self-start">
                <Picture addon={addon} src={i.picture} name={i.title} className="rounded-[5px]!" />
                <span className="flex h-3 items-center">{i.rating > 0 && <Stars n={i.rating} size={12} />}</span>
              </button>
            ))}
          </div>
        ) : shelf ? (
          <EmptyState title={`No ${count(addon, 0).slice(2)} yet`} action={{ label: `Add ${one(addon)}`, onClick: () => navigate(`/addons/${addon.id}`) }}>
            The {count(addon, 0).slice(2)} you add show up here, newest first.
          </EmptyState>
        ) : null}
      </Pad>
    </div>
  );
}
