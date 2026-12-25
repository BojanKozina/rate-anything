/**
 * Runs an add-on's script where it can do no harm: a worker inside a sandboxed frame. The
 * frame has no origin, so no login, storage or app page to reach; its policy lets it call
 * the listed websites and nothing else; and in a worker there is no page to draw on, no
 * way to move the frame elsewhere, and a script that never ends freezes nobody but itself.
 */
import { cleanHits, cleanPage } from './contract';
import type { Addon, Hit, Page } from './contract';

const GIVE_UP_MS = 20_000;
const SLOW = 'It took too long.';
const IDLE_MS = 120_000;
const ANSWER_MAX = 2_000_000;

/** What the script finds around it. It hands its functions over with rateAnything({ search, open }). */
const AROUND = `((HOSTS) => {
  let own;
  const send = postMessage.bind(self);
  self.rateAnything = given => { own = given; };
  // the policy blocks these anyway, but then it only looks like a website that is down
  const go = fetch;
  self.fetch = async (address, how) => {
    let host = '';
    try { host = new URL(address.url || address).hostname; } catch {}
    if (host && !HOSTS.includes(host)) throw new Error('it asked ' + host + ', which is not in its "hosts".');
    return go(address, how);
  };
  self.getJson = async address => {
    const r = await fetch(address, { credentials: 'omit' });
    if (!r.ok) throw Object.assign(new Error('answered ' + r.status), { status: r.status });
    return r.json();
  };
  addEventListener('message', async ({ data: { n, what, arg } }) => {
    try {
      if (!own || typeof own[what] !== 'function') throw new Error('The script has no ' + what + '().');
      send({ n, ok: JSON.stringify(await own[what](arg)) });
    } catch (e) {
      send({ n, error: String(e && e.message || e).slice(0, 300), kind: String(e && e.name || ''), status: Number(e && e.status) || 0, line: Number(/:(\\d+):\\d+/.exec(e && e.stack)?.[1]) || 0 });
    }
  });
})(HOSTS_HERE);
`;
/** Which line of the author's own file that was; ours come before theirs. */
const OURS = AROUND.split('\n').length - 1;
const at = (line: unknown) => (typeof line === 'number' && line > OURS ? ` (line ${line - OURS} of addon.js)` : '');
/** All the frame does: start the worker and pass messages along. */
const FRAME = `let w;
addEventListener('message', ({ data }) => {
  if (data.code === undefined) return w && w.postMessage(data);
  w = new Worker(URL.createObjectURL(new Blob([data.code], { type: 'text/javascript' })));
  w.onmessage = e => parent.postMessage(e.data, '*');
  w.onerror = e => parent.postMessage({ dead: String(e.message || 'The script could not start.').slice(0, 300), line: e.lineno }, '*');
});`;

type Answer = { n?: number; ok?: string; error?: string; kind?: string; status?: number; dead?: string; line?: number };
type Box = {
  frame: HTMLIFrameElement;
  ready: Promise<void>;
  waiting: Map<number, { ok: (v: string | undefined) => void; no: (e: Error) => void }>;
  /** When it last answered, or was asked something with nothing else waiting. */
  heard: number;
  idle?: ReturnType<typeof setTimeout>;
};
/** What the script's own trouble looks like, apart from a website's. */
export class ScriptError extends Error {}

const boxes = new Map<string, Box>();
let count = 0;

function shut(key: string, why: Error) {
  const box = boxes.get(key);
  if (!box) return;
  boxes.delete(key);
  clearTimeout(box.idle);
  box.frame.remove();
  box.waiting.forEach(w => w.no(why));
}

export const policy = (hosts: string[], nonce: string) =>
  `default-src 'none'; script-src 'nonce-${nonce}' blob:; worker-src blob:; connect-src ${hosts.map(h => `https://${h}`).join(' ') || "'none'"}`;

function start(key: string, addon: Addon, code: string): Box {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.hidden = true;
  frame.title = '';
  frame.srcdoc = `<meta http-equiv="Content-Security-Policy" content="${policy(addon.hosts, nonce)}"><script nonce="${nonce}">${FRAME}</script>`;
  const box: Box = {
    frame,
    waiting: new Map(),
    heard: Date.now(),
    ready: new Promise(ok => frame.addEventListener('load', () => {
      frame.contentWindow?.postMessage({ code: AROUND.replace('HOSTS_HERE', () => JSON.stringify(addon.hosts)) + code }, '*');
      ok();
    }, { once: true }))
  };
  boxes.set(key, box);
  window.addEventListener('message', hear); // the same one every time, so it is only added once
  document.body.append(frame);
  return box;
}

function hear(e: MessageEvent<Answer>) {
  const [key, box] = [...boxes].find(([, b]) => b.frame.contentWindow === e.source) ?? [];
  if (!key || !box || !e.data || typeof e.data !== 'object') return;
  const { n, ok, error, kind, status, dead, line } = e.data;
  if (dead !== undefined) return shut(key, new ScriptError(String(dead).slice(0, 300) + at(line)));
  box.heard = Date.now();
  const w = box.waiting.get(n as number);
  if (!w) return;
  box.waiting.delete(n as number);
  if (error === undefined) {
    if (ok !== undefined && (typeof ok !== 'string' || ok.length > ANSWER_MAX)) return w.no(new ScriptError('It sent more than the app can take.'));
    return w.ok(ok);
  }
  // fetch() fails with a TypeError when a website can't be reached, or isn't on the list
  const site = status || (kind === 'TypeError' && /fetch/i.test(error)) || kind === 'NetworkError' || kind === 'SyntaxError' && /JSON/.test(error);
  w.no(site ? Object.assign(new Error(error), { status }) : new ScriptError(error + at(line)));
}

async function ask(addon: Addon, code: string, what: 'search' | 'open', arg: string): Promise<unknown> {
  // another version, or another list of websites, is another box
  const key = JSON.stringify([addon.id, addon.hosts, code]);
  const box = boxes.get(key) ?? start(key, addon, code);
  clearTimeout(box.idle);
  let clock: ReturnType<typeof setTimeout> | undefined;
  try {
    await box.ready;
    const answer = await new Promise<string | undefined>((ok, no) => {
      const n = ++count;
      if (!box.waiting.size) box.heard = Date.now();
      box.waiting.set(n, { ok, no });
      clock = setTimeout(() => {
        box.waiting.delete(n);
        no(new Error(SLOW));
        // one slow website is no reason to stop what else is on its way; a script that never answers is
        if (!box.waiting.size || Date.now() - box.heard > 2 * GIVE_UP_MS) shut(key, new Error(SLOW));
      }, GIVE_UP_MS);
      if (boxes.get(key) !== box) return no(new Error('It stopped.'));
      box.frame.contentWindow?.postMessage({ n, what, arg }, '*');
    });
    return answer === undefined ? undefined : JSON.parse(answer);
  } finally {
    clearTimeout(clock);
    if (boxes.get(key) === box && !box.waiting.size) box.idle = setTimeout(() => shut(key, new Error('It stopped.')), IDLE_MS);
  }
}

/** An answer in the wrong shape is the script's fault, not its website's. */
const shaped = <T,>(clean: () => T): T => {
  try { return clean(); } catch (e) { throw new ScriptError((e as Error).message); }
};

export type Runnable = { addon: Addon; code: string };
export const searchAddon = async ({ addon, code }: Runnable, q: string): Promise<Hit[]> => {
  const raw = await ask(addon, code, 'search', q);
  return shaped(() => cleanHits(raw, addon));
};
export const openTitle = async ({ addon, code }: Runnable, id: string): Promise<Page> => {
  const raw = await ask(addon, code, 'open', id);
  return shaped(() => cleanPage(raw, addon));
};

/** What went wrong, for the person looking at it; the details are the author's and go to the console. */
export function trouble(e: unknown, addon: Addon): string {
  console.error(`[RateAnything] add-on ${addon.id}`, e);
  if (!navigator.onLine) return 'You’re offline. What you saved is still on your shelf.';
  if (e instanceof ScriptError) return `${addon.name} has a problem in its script: ${e.message}`;
  const status = (e as { status?: number })?.status;
  if (status === 429) return `${addon.name} has asked its website too often. Wait a minute and try again.`;
  if (status === 404) return 'Its website doesn’t have this one any more.';
  if ((e as Error)?.message === SLOW) return `${addon.name} took too long to answer. Try again in a moment.`;
  return `${addon.name} can’t reach its website right now. Try again in a moment.`;
}
