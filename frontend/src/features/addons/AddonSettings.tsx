import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { HugeiconsIcon } from '@hugeicons/react';
import { supabase } from '@/lib/supabaseClient';
import { errText } from '@/features/library/api';
import { Seg } from '@/components/Seg';
import { EDGE } from '@/features/media/parts';
import { GROUP, GROUP_ROW, RowText, Switch } from '@/features/profile/safetyUi';
import { backupOn, setBackup } from './backup';
import { ICON } from './icons';
import { InstallFrom } from './InstallFrom';
import { Picture, clearPictures, keepsPictures, picturesLimit, picturesSize, setPicturesLimit } from './pictures';
import { count } from './home';
import { useLooks, tileOf } from './Shared';
import { canShare, setShared, shares } from './share';
import { installed, itemsOf, sync, useStored } from './store';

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
      <Sharing say={say} />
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
            <InstallFrom onDone={o => say(`${o.addon.name} is under Add-ons in the top bar. Its page has a Reload button.`)} />
          </div>
        )}
      </div>
    </>
  );
}

/** Which shelves friends can see, one switch each. Off until someone turns it on. */
function Sharing({ say }: { say: (text: string) => void }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState('');
  const [onlyMe, setOnlyMe] = useState(false);
  const { data: on, failed, retry } = useStored(() => shares(true), 'shares');
  const { data: rows } = useStored(async () => Promise.all((await installed()).filter(r => r.on && r.off === null && canShare(r.addon.id))
    .map(async r => ({ row: r, items: await itemsOf(r) }))), 'sharing');
  useEffect(() => {
    void supabase.auth.getSession().then(async ({ data }) => {
      const id = data.session?.user.id;
      const got = id && await supabase.from('profiles').select('visibility').eq('id', id).maybeSingle();
      if (got) setOnlyMe(got.data?.visibility === 'private');
    });
  }, []);
  // switched on from another computer: it has to be possible to switch it off here too
  const away = [...(on ?? [])].filter(([id]) => rows && !rows.some(r => r.row.addon.id === id));
  const look = useLooks(away.map(([id]) => id));
  if (!rows || (!rows.length && !away.length)) return null;

  const flip = async (addon: { id: string; name: string }, to: boolean) => {
    if (busy) return;
    setBusy(addon.id);
    try {
      await setShared(addon, to, rows.find(r => r.row.addon.id === addon.id)?.items);
      say(to ? `Friends can see ${addon.name}` : `Friends no longer see ${addon.name}`);
    } catch (e) { say(errText(e, 'That didn’t work. Try again.')); }
    setBusy('');
  };
  const line = (addon: { id: string; name: string }, sign: React.ReactNode, tile: React.CSSProperties, under: string) => (
    <div key={addon.id} className={GROUP_ROW}>
      <span style={tile} className="flex h-12 w-18 shrink-0 items-center justify-center overflow-hidden rounded-[7px]">{sign}</span>
      <RowText t={addon.name} d={busy === addon.id ? 'Saving…' : under} />
      <Switch on={!!on?.has(addon.id)} label={`Friends can see ${addon.name}`} onFlip={() => { if (on) void flip(addon, !on.has(addon.id)); }} />
    </div>
  );
  return (
    <>
      {onlyMe && (
        <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3 border-l-3 border-ink py-1 pl-4.5">
          <p className="min-w-75 flex-1 text-[15px] leading-[1.5] text-ink/80"><b className="block text-[17px] text-ink">Your profile is set to Only me</b>Nobody can see these shelves until you change that. Your choices below are kept.</p>
          <button type="button" onClick={() => navigate('/settings/privacy')} className={EDGE}>Change who sees your profile</button>
        </div>
      )}
      <h3 className="mb-1 text-[18px] font-bold">Friends can see this</h3>
      <p className="mb-4 text-[16px] leading-[1.5] text-ink/76">Friends see your titles with their stars, status and hearts. They never see your notes.</p>
      {failed && <p role="alert" className="mb-3 text-body text-coral-soft">Couldn’t load what you share. <button type="button" onClick={retry} className="cursor-pointer font-bold text-ink underline underline-offset-4">Try again</button></p>}
      <div className={`${GROUP} mb-8`}>
        {rows.map(({ row: { addon }, items }) => {
          const shown = items.find(i => i.picture)?.picture;
          return line(addon, shown ? <span className={addon.shape === 'wide' ? 'w-13' : addon.shape === 'square' ? 'w-9' : 'w-6'}><Picture addon={addon} src={shown} className="rounded-[3px]!" /></span>
            : <HugeiconsIcon aria-hidden icon={ICON[addon.icon]} size={24} strokeWidth={1.7} />, tileOf(addon), count(addon, items.length));
        })}
        {away.map(([id, name]) => line({ id, name }, <HugeiconsIcon aria-hidden icon={ICON[look(id).addon?.icon ?? 'puzzle']} size={24} strokeWidth={1.7} />, tileOf(look(id).addon), 'Not installed on this computer'))}
      </div>
    </>
  );
}
