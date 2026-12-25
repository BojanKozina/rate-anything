import { useEffect, useState } from 'react';
import { errText } from '@/features/library/api';
import { Seg } from '@/components/Seg';
import { EDGE } from '@/features/media/parts';
import { GROUP, GROUP_ROW, RowText, Switch } from '@/features/profile/safetyUi';
import { backupOn, setBackup } from './backup';
import { InstallFrom } from './InstallFrom';
import { clearPictures, keepsPictures, picturesLimit, picturesSize, setPicturesLimit } from './pictures';
import { fromComputer } from './registry';
import { installed, sync } from './store';

const DEV = 'ra:addons:dev';
const LIMITS = [['500', '500 MB'], ['2048', '2 GB'], ['10240', '10 GB'], ['0', 'No limit']] as const;
const used = (n: number) => (n < 1e5 ? 'Nothing kept yet' : n < 1e9 ? `${(n / 1048576).toFixed(n < 1e7 ? 1 : 0)} MB used` : `${(n / 1073741824).toFixed(1)} GB used`);

export function AddonSettings({ say }: { say: (text: string) => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [sure, setSure] = useState(false);
  /** Asked before the pictures go. */
  const [clearing, setClearing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [size, setSize] = useState<number | null>(null);
  const [limit, setLimit] = useState<number | null>(null);
  const [dev, setDev] = useState(() => localStorage.getItem(DEV) === '1');

  useEffect(() => {
    void backupOn().then(v => setOn(v === true)).catch(() => {});
    if (!keepsPictures()) return;
    void picturesSize().then(setSize).catch(() => {});
    void picturesLimit().then(setLimit).catch(() => {});
  }, []);

  const flip = async (to: boolean) => {
    if (busy) return;
    setBusy(true);
    setSure(false);
    try {
      await setBackup(to);
      setOn(to);
      say(to ? 'Backup is on' : 'Backup is off, and the copy is deleted');
      if (to) for (const row of (await installed()).filter(r => r.on && !r.off)) await sync(row);
    } catch (e) { say(errText(e, 'That didn’t work. Try again.')); }
    setBusy(false);
  };

  return (
    <>
      <h2 className="mb-5 text-[26px] font-bold tracking-[-0.015em]">Add-ons</h2>
      <div className={GROUP}>
        <div className={GROUP_ROW}>
          <RowText t="Back up your ratings" d={sure
            ? 'This deletes the copy on your account. Ratings on this computer stay.'
            : 'Which title, your stars, status, date and heart, saved to your account. Notes, which version you own and titles you typed in stay on this computer.'} />
          {sure ? (
            <span className="flex gap-2.5">
              <button type="button" autoFocus onClick={() => setSure(false)} className={EDGE}>Keep it</button>
              <button type="button" onClick={() => void flip(false)} className={`${EDGE} text-coral-soft`}>Turn off</button>
            </span>
          ) : <Switch on={on === true} label="Back up your ratings" onFlip={() => { if (on === null || busy) return; if (on) setSure(true); else void flip(true); }} />}
        </div>
      </div>
      <div className={GROUP}>
        <div className={GROUP_ROW}>
          <RowText t="Saved pictures" d={!keepsPictures() ? 'The Windows app keeps add-on pictures on this computer. A browser doesn’t.' : clearing ? 'They load again from the internet when you next see them. Your ratings stay.' : size === null ? 'Measuring…' : `${used(size)}. ${limit === 0 ? 'They stay until you clear them.' : 'At the limit, the ones you haven’t seen for longest go first.'}`} />
          {clearing ? (
            <span className="flex gap-2.5">
              <button type="button" autoFocus onClick={() => setClearing(false)} className={EDGE}>Keep them</button>
              <button type="button" className={`${EDGE} text-coral-soft`} onClick={() => { setClearing(false); void clearPictures().then(() => { setSize(0); say('Pictures cleared'); }, () => say('Could not clear the pictures.')); }}>Clear {size === null ? 'them' : used(size).replace(' used', '')}</button>
            </span>
          ) : keepsPictures() && (
            <button type="button" disabled={!size} className={EDGE} onClick={() => setClearing(true)}>Clear</button>
          )}
        </div>
        {limit !== null && (
          <div className={GROUP_ROW}>
            <RowText t="Keep at most" d="Space for add-on pictures on this computer." />
            <Seg label="Keep at most" value={String(limit)} options={LIMITS as readonly (readonly [string, string])[]} onPick={v => {
              const was = limit;
              setLimit(Number(v));
              setPicturesLimit(Number(v)).then(picturesSize).then(setSize).catch(() => { setLimit(was); say('Could not change that.'); });
            }} />
          </div>
        )}
      </div>
      <div className={GROUP}>
        <div className={GROUP_ROW}>
          <RowText t="I make add-ons" d="Load one from this computer to try it out." />
          <Switch on={dev} label="I make add-ons" onFlip={() => { localStorage.setItem(DEV, dev ? '0' : '1'); setDev(!dev); }} />
        </div>
        {dev && (
          <div className="p-5">
            <InstallFrom find={fromComputer} label="Address on this computer" placeholder="http://localhost:4173/starter" warn={false} onDone={o => say(`${o.addon.name} is under More. Its page has a Reload button.`)} />
          </div>
        )}
      </div>
    </>
  );
}
