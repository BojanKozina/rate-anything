import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useDialog } from '@/components/overlay';
import { errText } from '@/features/library/api';
import { CORAL, EDGE } from '@/features/media/parts';
import { PANEL } from '@/features/profile/safetyUi';
import { FIELD_MAX, TITLE_MAX } from './contract';
import type { Addon, Fact, Item } from './contract';
import { one } from './home';
import { NOT_SAVED } from './parts';

const INPUT = 'mt-1.5 h-10 w-full rounded-control border border-ink/20 bg-sunk px-[13px] text-[15px] font-normal text-ink outline-none! transition-colors focus:border-coral';
const LABEL = 'block text-[14px] font-bold text-ink/72';

/** Names a title typed in by hand; stars and a note are on its page. */
export default function TypedDialog({ addon, item, start = '', onClose, onSave }: {
  addon: Addon;
  item?: Item;
  start?: string;
  onClose: () => void;
  onSave: (title: string, facts: Fact[], status: number | null) => Promise<void>;
}) {
  const panel = useDialog(true, onClose);
  const [title, setTitle] = useState(item?.title ?? start);
  const [values, setValues] = useState(() => addon.fields.map(f => item?.facts.find(x => x.label === f)?.value ?? ''));
  const [status, setStatus] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!title.trim()) return setError('Give it a title first.');
    setBusy(true);
    setError('');
    try {
      await onSave(title.trim(), addon.fields.flatMap((label, i) => (values[i].trim() ? [{ label, value: values[i].trim() }] : []))
        // from a field the add-on has renamed since: it is written down nowhere else
        .concat(item?.facts.filter(f => !addon.fields.includes(f.label)) ?? []), addon.statuses.length ? status : null);
    } catch (err) {
      setError(errText(err, NOT_SAVED));
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-x-0 bottom-0 top-7 z-70 flex items-center justify-center p-6">
      <div aria-hidden onClick={onClose} className="absolute inset-0 bg-[rgba(9,7,8,.7)]" />
      <div ref={panel} role="dialog" aria-modal="true" aria-label={item ? 'Edit title' : `Add ${one(addon)}`} tabIndex={-1} className={`${PANEL} w-140`}>
        <form onSubmit={e => void save(e)} className="flex flex-col gap-5">
          <h2 className="text-[26px] font-bold leading-[1.25] tracking-[-0.015em]">{item ? 'Edit title' : `Add ${one(addon)}`}</h2>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            <label className={`${LABEL} col-span-2`}>Title
              <input autoFocus value={title} maxLength={TITLE_MAX} aria-required onChange={e => setTitle(e.target.value)} className={INPUT} />
            </label>
            {addon.fields.map((f, i) => (
              <label key={f} className={LABEL}>{f}
                <input value={values[i]} maxLength={FIELD_MAX} onChange={e => setValues(v => v.map((x, n) => (n === i ? e.target.value : x)))} className={INPUT} />
              </label>
            ))}
          </div>
          {!item && addon.statuses.length > 0 && (
            <fieldset>
              <legend className={LABEL}>Status</legend>
              <div className="mt-1.5 flex flex-wrap gap-1 rounded-card bg-sunk p-1">
                {addon.statuses.map((s, i) => (
                  <label key={s} className="cursor-pointer">
                    <input type="radio" name="status" checked={status === i} onChange={() => setStatus(i)} className="peer sr-only" />
                    <span className="flex h-[34px] items-center rounded-md px-4 text-[14px] font-bold text-ink/60 transition-colors hover:text-ink peer-checked:bg-[#332c2e] peer-checked:text-ink peer-focus-visible:outline-2 peer-focus-visible:outline-coral">{s}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {!item && <p className="text-[14px] text-ink/62">It stays on this computer, also with the backup on. Export keeps a copy.</p>}
          {error && <p role="alert" className="text-meta text-coral-soft">{error}</p>}
          <div className="flex justify-end gap-2.5">
            <button type="button" onClick={onClose} className={EDGE}>Cancel</button>
            <button type="submit" disabled={busy} className={CORAL}>{item ? 'Save' : 'Add to your shelf'}</button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
