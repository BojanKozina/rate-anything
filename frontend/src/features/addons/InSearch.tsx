import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { Spinner } from '@/components/controls';
import type { Hit } from './contract';
import { useSearch } from './AddonPage';
import { Picture } from './pictures';
import { refresh } from './registry';
import { installed, useStored } from './store';
import type { Installed } from './store';

/** The installed ones that can be searched, or nothing while there are none. */
export function useSearchable(): Installed[] {
  const { data } = useStored(installed, 'installed');
  // one that was blocked must not go on running in here
  useEffect(() => { void refresh().catch(e => console.warn('[RateAnything] add-ons not refreshed', e)); }, []);
  return data?.filter(r => r.on && !r.off && r.addon.hosts.length > 0) ?? [];
}

/** The main search's last stop: a row per add-on, so one that fails only says so in its own. */
export function InAddons({ rows, q, onLeave }: { rows: Installed[]; q: string; onLeave: () => void }) {
  return <div className="flex flex-col gap-9">{rows.map(r => <Row key={r.addon.id} row={r} q={q} onLeave={onLeave} />)}</div>;
}

const FEW = 6;
function Row({ row, q, onLeave }: { row: Installed; q: string; onLeave: () => void }) {
  const navigate = useNavigate();
  const { addon } = row;
  const { hits, error, busy } = useSearch(row, q);
  const open = (h: Hit) => {
    onLeave();
    navigate(`/addons/${addon.id}/t/${encodeURIComponent(h.id)}`, { state: { hit: h } });
  };
  return (
    <section aria-label={addon.name} aria-busy={busy}>
      <h3 className="mb-3 flex items-center gap-3 border-b border-white/14 pb-2.5 text-title font-bold">
        {addon.name} {busy && <Spinner label={`Searching ${addon.name}`} />}
      </h3>
      {error ? <p role="alert" className="text-body text-coral-soft">{error}</p>
        : q.length < 2 ? <p className="text-body text-white/70">Type at least two letters.</p>
        : !hits ? <p role="status" className="text-body text-white/70">Searching…</p>
        : !hits.length ? <p role="status" className="text-body text-white/70">Nothing found.</p>
        : (
          <div className="grid grid-cols-6 gap-4">
            {hits.slice(0, FEW).map(h => (
              <button key={h.id} type="button" data-hit data-cell title={h.title} onClick={() => open(h)} className="min-w-0 cursor-pointer text-left">
                <Picture addon={addon} src={h.picture} />
                <b className="mt-2 block truncate text-body">{h.title}</b>
                {h.subtitle && <span className="block truncate text-meta text-white/60">{h.subtitle}</span>}
              </button>
            ))}
          </div>
        )}
    </section>
  );
}
