/**
 * Settings: everything here is the signed-in user's own. Passwords are checked by
 * the database (password_ok) rather than by signing in again, which would add a
 * new device to the list.
 */
import { supabase } from '@/lib/supabaseClient';
import { backupOn, backupRows } from '@/features/addons/backup';
import { toFile } from '@/features/addons/contract';
import { clearPictures, keepsPictures } from '@/features/addons/pictures';
import { forgetOwner, installed, itemsOf } from '@/features/addons/store';

export type RequestRule = 'everyone' | 'fof' | 'nobody';
export type Device = { id: string; name: string; kind: 'desktop' | 'phone'; lastUsed: string; current: boolean };

export async function savePrivacy(me: string, patch: { friend_requests?: RequestRule; share_activity?: boolean }) {
  const { error } = await supabase.from('profiles').update(patch).eq('id', me);
  if (error) throw error;
}

/** "Chrome on Windows" from a user agent; enough to tell your own devices apart. */
export function deviceName(ua: string | null): Pick<Device, 'name' | 'kind'> {
  if (!ua) return { name: 'Unknown device', kind: 'desktop' };
  const os = /iPhone|iPad/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  const app = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari' : 'RateAnything';
  return { name: os ? `${app} on ${os}` : app, kind: os === 'iPhone' || os === 'Android' ? 'phone' : 'desktop' };
}

export async function fetchDevices(): Promise<Device[]> {
  const { data, error } = await supabase.rpc('my_sessions');
  if (error) throw error;
  return ((data ?? []) as { id: string; user_agent: string | null; last_used: string; current: boolean }[])
    .map(r => ({ id: r.id, ...deviceName(r.user_agent), lastUsed: r.last_used, current: r.current }));
}

export async function endSession(id: string) {
  const { error } = await supabase.rpc('end_session', { sid: id });
  if (error) throw error;
}

export async function signOutOthers() {
  const { error } = await supabase.auth.signOut({ scope: 'others' });
  if (error) throw error;
}

async function checkPassword(pw: string) {
  const { data, error } = await supabase.rpc('password_ok', { pw });
  if (error) throw error;
  if (!data) throw new Error('That password isn’t right.');
}

/** Sends a confirmation link to the new address; nothing changes until it is clicked. */
export async function changeEmail(email: string, pw: string) {
  await checkPassword(pw);
  const { error } = await supabase.auth.updateUser({ email });
  // Saying "already registered" would tell anyone signed in which emails have
  // accounts, so that one answer looks the same as success. Rate limits, bad
  // addresses and network trouble still come through.
  if (error && !takenEmail(error)) throw error;
}

/** Supabase's "this email belongs to someone else", in either of its shapes. */
export const takenEmail = (e: { code?: string; status?: number; message?: string }) =>
  e.code === 'email_exists' || /already (been )?registered/i.test(e.message ?? '');

/**
 * One of the change's codes. With Supabase's "Secure email change" on, both the new
 * and the current address get one, and the email switches only after both. Returns
 * the account's email afterwards, so the caller can tell which step it is on.
 */
export async function confirmEmailChange(email: string, token: string): Promise<string> {
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: 'email_change' });
  if (error) throw error;
  return data.user?.email ?? (await supabase.auth.getUser()).data.user?.email ?? '';
}

/** Changes it, then signs every other device out. False when only that last part failed: the new password already counts. */
export async function changePassword(current: string, next: string): Promise<boolean> {
  await checkPassword(current);
  const { error } = await supabase.auth.updateUser({ password: next });
  if (error) throw error;
  return signOutOthers().then(() => true, () => false);
}

export async function deleteAccount(me: string, username: string, pw: string) {
  // check both confirmations before the avatar files go, since that step cannot be undone
  await checkPassword(pw);
  const { data: prof, error: profErr } = await supabase
    .from('profiles')
    .select('username')
    .eq('id', me)
    .single<{ username: string }>();
  if (profErr) throw profErr;
  if (prof.username !== username.trim().toLowerCase()) throw new Error('That username doesn’t match.');
  // the avatar files are not rows: the database cannot reach them, so they go first
  const { data: files } = await supabase.storage.from('avatars').list(me);
  if (files?.length) await supabase.storage.from('avatars').remove(files.map(f => `${me}/${f.name}`));
  const { error } = await supabase.rpc('delete_my_account', { confirm_username: username, pw });
  if (error) throw error;
  // the account is gone either way: leftovers on this computer are not worth an error
  forgetLocal(me);
  await forgetOwner(me).catch(e => console.warn('[RateAnything] add-on ratings not cleared', e));
  if (keepsPictures()) await clearPictures().catch(e => console.warn('[RateAnything] add-on pictures not cleared', e));
}

/** Recent searches, bingo and the like: their keys carry the account's id, except these two. */
export function forgetLocal(me: string) {
  for (const k of Object.keys(localStorage)) {
    if (k.startsWith('ra:') && k.split(':').includes(me)) localStorage.removeItem(k);
  }
  localStorage.removeItem('ra:friends-cleared');
  localStorage.removeItem('ra:diary-look');
}

export type Export = Record<string, unknown> & { library: Record<string, unknown>[] };

export async function exportData(): Promise<Export> {
  const { data, error } = await supabase.rpc('export_my_data');
  if (error) throw error;
  // removed add-ons too: their ratings are still here. Each one is what Import on its page takes.
  const addons = (await Promise.all((await installed()).map(async r => ({ r, items: await itemsOf(r) }))))
    .filter(a => a.items.length)
    .map(({ r, items }) => ({ name: r.addon.name, ...JSON.parse(toFile(r.addon, items)) }));
  // asked from the server: it may have been turned on at another computer
  const backup = (await backupOn(true)) ? (await backupRows()).map(r => ({ ...r, rating: r.rating === null ? null : r.rating / 2 })) : null;
  return { ...(data as Export), addons_on_this_computer: addons, ...(backup && { addon_backup: backup }) };
}

/** The library as CSV: one row per thing, the columns of the first. */
export function toCsv(rows: Record<string, unknown>[]): string {
  const cols = ['title', 'type', 'status', 'rating', 'rated_at', 'finished_at', 'added_at', 'favourite'];
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\n');
}

export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 1–4 like the handoff: length, mixed case, digits with symbols. 0 when empty. */
export function strength(p: string): number {
  if (!p) return 0;
  let n = 0;
  if (p.length >= 8) n++;
  if (p.length >= 12) n++;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) n++;
  if (/[0-9]/.test(p) && /[^A-Za-z0-9]/.test(p)) n++;
  return Math.max(1, n);
}
