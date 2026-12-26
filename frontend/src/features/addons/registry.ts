/**
 * The list of accepted add-ons, a repo of its own so changing it never needs an app release.
 * An entry without `repo` is one of ours and sits beside the list. Anyone else's names the
 * repo and one exact version of it, or a branch once its author is trusted; the websites it
 * may reach are the ones in the entry, so a new one always has to be accepted first.
 */
import { checkAddon } from './contract';
import type { Addon } from './contract';
import { installed, setInstalled, switchOff } from './store';

const LIST: string = import.meta.env.VITE_ADDON_LIST ?? 'https://raw.githubusercontent.com/BojanKozina/rate-anything-addons/main/registry.json';
export const MAKE_ONE = 'https://github.com/BojanKozina/rate-anything-addons#readme';

const CODE_MAX = 200_000;
const FRESH_MS = 10 * 60_000;

export type Badge = 'official' | 'trusted' | 'verified' | 'link' | 'local';
/** Where one came from, and so where its next version is. */
export type Offer = {
  addon: Addon;
  base: string;
  badge: Badge;
  code?: string;
  /** The pictures that came along with files, as data: addresses. */
  files?: Record<string, string>;
};
/** In place of an address, for one that came as files and brought its script along. */
const FILES = 'file:';
export type Listing = { offers: Offer[]; blocked: Map<string, string> };

/** The network's fault, not the add-on's. */
class Unreachable extends Error {}

async function read(address: string): Promise<string> {
  let r: Response;
  try {
    r = await fetch(address, { cache: 'no-cache', signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new Unreachable('Could not reach it. Check your connection and try again.');
  }
  if (r.status === 404) throw new Error('There’s no add-on at that link. Check it and try again.');
  if ((r.status === 403 || r.status === 429) && address.startsWith('https://api.github.com/')) throw new Error('GitHub allows 60 look-ups an hour from one connection, and yours are used up. Try again in an hour, or download its addon.json and addon.js and choose “From files”.');
  if (!r.ok) throw new Unreachable(`Could not read it (${r.status}). Try again in a moment.`);
  return r.text();
}
/** Says where it stops making sense: a forgotten comma is hard to find. */
export function parse(text: string): unknown {
  try { return JSON.parse(text); } catch (e) {
    const line = /line \d+/.exec((e as Error).message)?.[0];
    throw new Error(`Its addon.json is not valid JSON${line ? `. Look around ${line} for a missing or extra comma or quote` : ''}.`);
  }
}
const json = async (address: string): Promise<unknown> => parse(await read(address));

const SHA = /^[0-9a-f]{40}$/;
const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const PATH = /^([A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const raw = (repo: string, ref: string, path: string) => `https://raw.githubusercontent.com/${repo}/${ref}/${path ? `${path}/` : ''}`;

type Entry = { id: string; base: string; badge: Badge; hosts: string[] | null };
/** The entry, or null for one that breaks the list's own rules. */
export function readEntry(e: unknown): Entry | null {
  const { id, path, repo, ref, trusted, hosts } = (e ?? {}) as Record<string, unknown>;
  if (typeof id !== 'string' || id.includes('.') || typeof path !== 'string' || (path && !PATH.test(path))) return null;
  if (repo === undefined) return path ? { id, base: new URL(`${path}/`, LIST).href, badge: 'official', hosts: null } : null;
  if (typeof repo !== 'string' || !REPO.test(repo) || typeof ref !== 'string' || !Array.isArray(hosts)) return null;
  if (trusted === true ? !PATH.test(ref) : !SHA.test(ref)) return null;
  return { id, base: raw(repo, ref, path), badge: trusted === true ? 'trusted' : 'verified', hosts: hosts.map(String) };
}

async function offerOf(e: Entry): Promise<Offer> {
  const addon = checkAddon(await json(`${e.base}addon.json`));
  if (addon.id !== e.id) throw new Error('Its id differs from the one in the list.');
  const fresh = e.hosts && addon.hosts.find(h => !e.hosts!.includes(h));
  if (fresh) throw new Error(`It wants to use ${fresh}, which hasn’t been accepted.`);
  return { addon, base: e.base, badge: e.badge };
}

let last: { at: number; got: Promise<Listing> } | null = null;
/** Bad entries are left out, not fatal: one broken add-on must not take the list down. */
export function fetchList(): Promise<Listing> {
  if (last && Date.now() - last.at < FRESH_MS) return last.got;
  const got = (async () => {
    const all = (await json(LIST)) as { addons?: unknown; blocked?: unknown };
    if (!Array.isArray(all?.addons)) throw new Error('The list of add-ons could not be read.');
    // shortcut: one request per add-on, fine for dozens; let the list carry the details past 100
    let missed = false;
    const offers = await Promise.all(all.addons.slice(0, 200).map(async e => {
      const entry = readEntry(e);
      try {
        if (!entry) throw new Error('The entry breaks the rules of the list.');
        return await offerOf(entry).catch(e => { missed ||= e instanceof Unreachable; throw e; });
      } catch (why) {
        console.warn('[RateAnything] add-on left out', e, why);
        return [];
      }
    }));
    const blocked = new Map((Array.isArray(all.blocked) ? all.blocked : []).flatMap(b =>
      typeof b?.id === 'string' ? [[b.id, String(b.why ?? '').slice(0, 200)] as const] : []));
    // some didn't answer: whoever looks next asks again
    if (missed) last = null;
    return { offers: offers.flat().sort((a, b) => a.addon.name.localeCompare(b.addon.name)), blocked };
  })();
  last = { at: Date.now(), got };
  got.catch(() => { last = null; });
  return got;
}

/** The script. An add-on that reaches no website has none. */
async function codeOf({ addon, base, code: own }: Offer): Promise<string> {
  if (!addon.hosts.length) return '';
  const code = base === FILES ? own ?? '' : await read(`${base}addon.js`);
  if (code.length > CODE_MAX) throw new Error('Its script is too big.');
  return code;
}
export async function install(offer: Offer) {
  await setInstalled({ ...offer, code: await codeOf(offer), on: true, off: null });
}

/** Brings what is installed up to the list: new versions in, bad ones switched off. */
export async function refresh() {
  const rows = await installed();
  if (!rows.length) return;
  const { offers, blocked } = await fetchList();
  // before any update, which can fail or take long
  for (const { addon, off } of rows) {
    const why = blocked.get(addon.id) ?? null;
    if (why !== off) await switchOff(addon.id, why);
  }
  for (const row of rows) {
    const now = offers.find(o => o.addon.id === row.addon.id);
    if (!now || blocked.has(row.addon.id)) continue;
    try {
      const code = await codeOf(now);
      if (code === row.code && now.badge === row.badge && JSON.stringify(now.addon) === JSON.stringify(row.addon)) continue;
      // it may have been removed while its script was on its way
      const { on } = (await installed()).find(r => r.addon.id === row.addon.id) ?? row;
      await setInstalled({ ...now, code, on, off: null });
    } catch (e) {
      console.warn('[RateAnything] add-on not updated', row.addon.id, e);
    }
  }
}

/** github.com/someone/repo, or a folder inside one. */
export function parseLink(text: string): { repo: string; ref: string; path: string } | null {
  const m = /^(?:https:\/\/)?(?:www\.)?github\.com\/([^/\s?#]+\/[^/\s?#]+?)(?:\.git)?(?:\/tree\/([^/\s?#]+)(?:\/([^\s?#]+?))?)?\/?(?:[?#].*)?$/i.exec(text.trim());
  if (!m) return null;
  const [, repo, ref = 'HEAD', path = ''] = m;
  return REPO.test(repo) && PATH.test(ref) && (!path || PATH.test(path)) ? { repo, ref, path } : null;
}

/** Whoever it belongs to goes in front of its id, so it can't take a listed one's place. */
const under = (owner: string, addon: unknown, strict = false) =>
  checkAddon({ ...(addon as object), id: `${owner.toLowerCase()}.${String((addon as { id?: unknown })?.id).replace(/\./g, '-')}` }, strict);

/** What a GitHub link holds, fixed to the version it has right now. */
export async function fromLink(text: string): Promise<Offer> {
  const at = parseLink(text);
  if (!at) throw new Error('That isn’t a link to a GitHub repo.');
  const commit = (await json(`https://api.github.com/repos/${at.repo}/commits/${at.ref}`)) as { sha?: unknown };
  if (typeof commit?.sha !== 'string' || !SHA.test(commit.sha)) throw new Error('GitHub didn’t say which version that is.');
  const base = raw(at.repo, commit.sha, at.path);
  const addon = under(at.repo.split('/')[0], await json(`${base}addon.json`));
  const { blocked } = await fetchList().catch(() => { throw new Error('Could not check that this add-on is safe to install. Try again.'); });
  if (blocked.has(addon.id)) throw new Error('This add-on has been blocked.');
  return { addon, base, badge: 'link' };
}

/** The two files, downloaded by hand. Nothing says whose they are, so they all share one owner. */
export async function fromFiles(files: File[]): Promise<Offer> {
  // a folder can hold other files, such as package.json
  const find = (name: string, end: string) => files.find(f => f.name.toLowerCase() === name) ?? files.find(f => f.name.toLowerCase().endsWith(end));
  const [settings, script] = [find('addon.json', '.json'), find('addon.js', '.js')];
  if (!settings) throw new Error('There’s no addon.json in that folder, so it isn’t an add-on. Try another one.');
  if (settings.size > CODE_MAX || (script?.size ?? 0) > CODE_MAX) throw new Error('That file is too big for an add-on.');
  const addon = under('file', parse(await settings.text()));
  if (addon.hosts.length && !script) throw new Error('This add-on has a script too. Choose addon.json and addon.js together.');
  const pictures = await Promise.all(addon.showcase.map(async p => {
    const f = files.find(f => f.name === p.split('/').pop());
    if (f && f.size > SHOWN_MAX) throw new Error(`${f.name} is too big: a picture in the showcase can have up to 300 KB.`);
    return f ? [[p, await dataUrl(f)] as const] : [];
  }));
  return { addon, base: FILES, badge: 'link', code: await script?.text() ?? '', files: Object.fromEntries(pictures.flat()) };
}
const SHOWN_MAX = 300_000;
const dataUrl = (f: File) => new Promise<string>((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result as string);
  r.onerror = () => no(r.error);
  r.readAsDataURL(f);
});

/** Where the pictures beside its name are. One that lies next to addon.json comes from the same place as that. */
export const showcaseOf = ({ addon, base, files }: Offer) =>
  addon.showcase.flatMap(p => (p.startsWith('https:') ? p : base === FILES ? files?.[p] ?? [] : base + p));

/** For authors: straight from their own computer, and nowhere else. */
export async function fromComputer(address: string): Promise<Offer> {
  const u = URL.canParse(address.trim()) ? new URL(address.trim()) : null;
  if (!u || u.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error('Start with http://localhost, for example http://localhost:4173/starter');
  const base = `${u.origin}${u.pathname.replace(/\/+$/, '')}/`;
  return { addon: under('local', await json(`${base}addon.json`), true), base, badge: 'local' };
}
