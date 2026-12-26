import { useState } from 'react';
import { CORAL, EDGE } from '@/features/media/parts';
import { Modal } from '@/features/profile/safetyUi';
import { APP_VERSION, checkAndInstallUpdate } from '@/lib/version';

/** Asks before anything is downloaded. */
export function UpdateDialog({ version, onClose }: { version: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true);
    setErr('');
    const res = await checkAndInstallUpdate();
    if (res.kind === 'restarting') return; // the app is closing: the button stays as it is
    setBusy(false);
    if (res.kind === 'error') setErr(res.message);
    else onClose();
  };
  return (
    <Modal label={`Update to ${version}?`} width={440} onClose={() => { if (!busy) onClose(); }}>
      <h2 className="text-[26px] font-bold leading-[1.15] tracking-[-0.02em]">Update to {version}?</h2>
      <p className="m-0 text-[16px] leading-[1.5] text-ink/78">You have {APP_VERSION}. RateAnything downloads the new version, then closes and opens again by itself.</p>
      {err && <p role="alert" className="m-0 text-meta text-coral-soft">{err}</p>}
      <div className="flex justify-end gap-2.5">
        <button type="button" onClick={onClose} disabled={busy} className={EDGE}>Not now</button>
        <button type="button" onClick={() => void go()} disabled={busy} className={CORAL}>{busy ? 'Downloading…' : 'Update'}</button>
      </div>
    </Modal>
  );
}
