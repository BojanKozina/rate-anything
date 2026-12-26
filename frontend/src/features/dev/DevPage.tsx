/**
 * /dev: the Dev Console. Without the dev role it is the plain Not found page, so
 * the route gives nothing away; the database checks the role again on every call.
 * Numbers, users and reviews refresh on their own every 30 seconds.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { NotFound } from '@/components/errors/pages';
import { HiddenRail } from '@/components/HiddenRail';
import { getPreviousRoute, routeLabel } from '@/lib/lastRoute';
import { Toast } from '@/features/notifications/parts';
import { refreshStatus, useAppStatus } from '@/lib/appStatus';
import type { BannerTone } from '@/lib/appStatus';
import { supabase } from '@/lib/supabaseClient';
import { CONTACT } from '@/features/settings/docs';
import {
  PROVIDERS, REASONS, REASON_LABEL, VERSION_RE, ago, deleteReview, reportCounts, topReason, fetchReviews, fetchSettings, fetchStats, fetchUser, findUsers, ping,
  removeReview, resetProfile, restoreReview, saveSettings, stars, suspend, unsuspend
} from './api';
import type { Ping, ReasonKey, Review, Settings, Stats, UserDetail, UserRow } from './api';
import { MlInspector } from './MlInspector';

const REFRESH_MS = 30_000;
const KC = { game: 'var(--color-games)', movie: 'var(--color-movies)', book: 'var(--color-books)' } as const;
const KIND = { game: 'Game', movie: 'Movie', book: 'Book' } as const;
const MINT = 'var(--color-mint)', GOLD = 'var(--color-gold)', RED = 'var(--color-coral-soft)';
const TONES: [BannerTone, string, string, string][] = [
  ['info', 'Info', 'color-mix(in oklab, var(--color-games) 13%, transparent)', 'var(--color-games-tint)'],
  ['warning', 'Warning', 'color-mix(in oklab, var(--color-gold) 13%, transparent)', GOLD],
  ['release', 'Release', 'color-mix(in oklab, var(--color-mint) 12%, transparent)', MINT]
];

const H2 = 'm-0 text-title font-extrabold';
const SUB = 'text-meta text-ink-muted';
const LBL = 'text-meta font-bold text-ink-muted';
const SEC = 'flex flex-col gap-5 border-t border-white/7 py-8.5';
const LI = 'flex items-center gap-3.5 border-t border-white/6 py-3.5';
const BTN = 'inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap font-bold aria-disabled:cursor-default aria-disabled:opacity-45';
const MD = 'h-10 rounded-control px-4 text-meta';
const SM = 'h-8 rounded-control px-3 text-meta';
const MAIN = `${BTN} bg-coral text-ink-inverse hover:bg-coral-hover`;
const GHOST = `${BTN} border border-white/18 text-ink hover:border-white/32 hover:bg-white/6`;
const FIELD = 'w-full rounded-control border border-white/16 bg-sunk px-3.25 text-body font-medium text-ink outline-none focus:border-coral focus:shadow-ring';
const OPEN = 'flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 rounded-card text-left [&:hover_.nm]:underline [&:hover_.nm]:decoration-white/40 [&:hover_.nm]:underline-offset-4';

export default function DevPage() {
  const status = useAppStatus();
  if (!status) return <div className="min-h-full bg-ground" />;
  if (!status.dev) return <NotFound />;
  return <Console />;
}

type Drawer = { kind: 'user'; id: string } | { kind: 'review'; review: Review } | null;
type Say = (text: string, undo?: () => void) => void;
type Sure = { title: string; body: string; go: string; run: () => Promise<void> };
/** The reason dialog: who or what it acts on, and what was reported about it. */
type Act =
  | { kind: 'suspend'; user: { id: string; username: string }; counts: Partial<Record<ReasonKey, number>> | null; done?: () => void }
  | { kind: 'remove'; review: Review; counts: Partial<Record<ReasonKey, number>> | null };

function Console() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<'ops' | 'ml'>('ops');
  const [me, setMe] = useState('');
  const [stats, setStats] = useState<Stats | null>(null);
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [q, setQ] = useState('');
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [act, setAct] = useState<Act | null>(null);
  /** The are-you-sure for actions with no undo. */
  const [sure, setSure] = useState<Sure | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say: Say = useCallback((text, undo) => {
    clearTimeout(timer.current);
    setToast({ text, undo: undo && (() => { setToast(null); undo(); }) });
    timer.current = setTimeout(() => setToast(null), 5000);
  }, []);

  // devs are left out: they can't be suspended, and resetting one by accident helps nobody
  const shown = users?.filter(u => !u.dev);
  const loadUsers = useCallback(() => findUsers(q).then(setUsers).catch(() => setUsers([])), [q]);
  const load = useCallback(() => {
    fetchStats().then(setStats).catch(() => {});
    fetchReviews().then(setReviews).catch(() => setReviews([]));
  }, []);

  useEffect(() => {
    (async () => {
      const id = (await supabase.auth.getSession()).data.session?.user.id;
      if (!id) return;
      const { data } = await supabase.from('profiles').select('username').eq('id', id).single<{ username: string }>();
      setMe(data?.username ?? '');
    })();
    load();
    return () => clearTimeout(timer.current);
  }, [load]);

  // the search waits for a pause in typing; the refresh keeps the current search
  useEffect(() => {
    const t = setTimeout(() => void loadUsers(), 250);
    return () => clearTimeout(t);
  }, [loadUsers]);
  useEffect(() => {
    const t = setInterval(() => { load(); void loadUsers(); }, REFRESH_MS);
    return () => clearInterval(t);
  }, [load, loadUsers]);

  const run = async (call: () => Promise<void>, after: () => void) => {
    try {
      await call();
      after();
    } catch (e) {
      say((e as { message?: string }).message || 'That didn’t work. Try again.');
    }
  };

  const reset = (u: { id: string; username: string }, done?: () => void) => setSure({
    title: `Reset @${u.username}’s profile?`,
    body: 'Their bio, avatar and favourites are cleared for good. Their ratings and shelves stay. This can’t be undone.',
    go: 'Reset profile',
    run: () => run(() => resetProfile(u.id), () => { say(`@${u.username}’s bio, avatar and favourites were reset`); void loadUsers(); done?.(); })
  });

  const del = (r: Review) => setSure({
    title: 'Delete this review?',
    body: `@${r.username}’s review of ${r.title} is deleted for good. They won’t be told, and it can’t be undone. Their rating stays.`,
    go: 'Delete review',
    run: () => run(() => deleteReview(r.id), () => {
      setReviews(rs => rs?.filter(x => x.id !== r.id) ?? rs);
      setDrawer(d => (d?.kind === 'review' && d.review.id === r.id ? null : d));
      say(`Review of ${r.title} deleted`);
      fetchStats().then(setStats).catch(() => {});
    })
  });

  const toggleSuspend = async (u: { id: string; username: string; suspended: boolean }, done?: () => void) => {
    if (u.suspended) return run(() => unsuspend(u.id), () => { say(`@${u.username} can sign in again`); void loadUsers(); done?.(); });
    setAct({ kind: 'suspend', user: u, counts: null, done });
    // the counts come from their reports; the dialog shows the general reason until they land
    const d = await fetchUser(u.id).catch(() => null);
    setAct(a => (a?.kind === 'suspend' && a.user.id === u.id ? { ...a, counts: reportCounts(d?.reports.map(r => r.reason) ?? []) } : a));
  };

  const remove = (r: Review) =>
    setAct({ kind: 'remove', review: r, counts: r.report_reasons ? reportCounts(r.report_reasons) : null });

  const confirm = (a: Act, why: string, note: string) => {
    setAct(null);
    if (a.kind === 'suspend') {
      const u = a.user;
      return run(() => suspend(u.id, why, note), () => {
        say(`@${u.username} suspended for ${why.toLowerCase()}`,
            () => void run(() => unsuspend(u.id), () => { void loadUsers(); a.done?.(); }));
        void loadUsers();
        a.done?.();
      });
    }
    const r = a.review;
    return run(() => removeReview(r.id, why, note), () => {
      setReviews(rs => rs?.filter(x => x.id !== r.id) ?? rs);
      setDrawer(d => (d?.kind === 'review' && d.review.id === r.id ? null : d));
      say(`Review of ${r.title} suspended for ${why.toLowerCase()}`, () => void run(() => restoreReview(r.id), load));
      fetchStats().then(setStats).catch(() => {});
    });
  };

  const prev = getPreviousRoute();
  const hasPrev = Boolean(prev && prev !== '/dev');

  return (
    <div className="min-h-full bg-ground text-white">
      <HiddenRail
        label={hasPrev ? `Back to ${routeLabel(prev)}` : 'Back to home'}
        onBack={() => (hasPrev ? navigate(-1) : navigate('/home'))}
      />
      <div className="mx-auto flex max-w-295 flex-col px-11 pb-30 pt-10">
        <header className="flex items-end justify-between gap-4 pb-7">
          <div className="flex flex-col gap-2">
            <h1 className="m-0 text-section font-extrabold">Dev Console</h1>
            <span className={SUB}>Signed in as @{me || '…'} · /dev</span>
          </div>
          <div className="flex items-center rounded-control border border-white/14 bg-panel p-0.5">
            {([
              ['ops', 'Operations'],
              ['ml', 'ML Inspector']
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={tab === key}
                onClick={() => setTab(key)}
                className={`cursor-pointer rounded-[3px] px-3.5 py-1.5 text-meta font-bold transition-colors ${
                  tab === key ? 'bg-white/12 text-white' : 'text-ink-muted hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </header>

        {tab === 'ml' ? (
          <MlInspector />
        ) : (
        <>
        <Apis>{apis => <StatsRow stats={stats} apis={apis} />}</Apis>

        <Ops say={say} />

        <section className={SEC} aria-labelledby="dv-md">
          <h2 className={H2} id="dv-md">Users and reviews</h2>
          <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-2 lg:gap-14">
            <div className="flex min-w-0 flex-col gap-3">
              <span className="text-body font-extrabold">Find a user</span>
              <input className={`${FIELD} h-10.5`} placeholder="Search by @username or email…" aria-label="Search by username or email"
                     value={q} onChange={e => setQ(e.target.value)} />
              <div className="flex flex-col">
                {shown?.map(u => (
                  <div key={u.id} className={LI} style={{ opacity: u.suspended ? 0.55 : 1 }}>
                    <button type="button" className={OPEN} onClick={() => setDrawer({ kind: 'user', id: u.id })} aria-label={`Open @${u.username}`}>
                      <Av name={u.username} avatar={u.avatar} color={u.color} />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.75">
                        <span className="nm flex items-center gap-2 text-body font-extrabold">
                          @{u.username}
                          {u.suspended && <Tag red>Suspended</Tag>}
                          {u.dev && <Tag>Dev</Tag>}
                        </span>
                        <span className="truncate text-meta text-ink-muted">Joined {month(u.joined)} · {u.shelf_items} shelf {u.shelf_items === 1 ? 'item' : 'items'}</span>
                        <span className="truncate text-micro text-ink-faint">{u.email}</span>
                      </span>
                    </button>
                    <button type="button" className={`${GHOST} ${SM}`} onClick={() => void reset(u)}>Reset profile</button>
                    {!u.dev && (
                      <button type="button" className={`${GHOST} ${SM}`} style={{ color: u.suspended ? MINT : RED }} onClick={() => void toggleSuspend(u)}>
                        {u.suspended ? 'Unsuspend' : 'Suspend'}
                      </button>
                    )}
                  </div>
                ))}
                {shown?.length === 0 && <span className={`${SUB} border-t border-white/6 py-3.5`}>No one matches “{q.trim()}”.</span>}
              </div>
            </div>

            <div className="flex min-w-0 flex-col gap-3">
              <div className="flex h-5.5 items-center justify-between gap-4">
                <span className="text-body font-extrabold">Recent public reviews</span>
                <span className={SUB}>{reviews ? `${reviews.length} newest` : ''}</span>
              </div>
              <div className="lg:mt-13.5 flex flex-col">
                {reviews?.map(r => (
                  <div key={r.id} className={`${LI} items-start motion-safe:animate-[stIn_.25s_ease-out_both]`}>
                    <button type="button" className={`${OPEN} items-start`} onClick={() => setDrawer({ kind: 'review', review: r })}
                            aria-label={`Open review of ${r.title} by @${r.username}`}>
                      <span className="flex min-w-0 flex-1 flex-col gap-1.25">
                        <span className="flex flex-wrap items-center gap-2 text-meta">
                          <span className="font-extrabold">@{r.username}</span>
                          {r.reposted && <Tag>Reposted</Tag>}
                          <span className="text-ink-faint">on</span>
                          <span className="nm font-bold">{r.title}</span>
                          <K type={r.type} />
                          <span className="text-meta text-ink-muted">{KIND[r.type]}</span>
                          <span className="text-meta text-gold">{stars(r.rating)}</span>
                        </span>
                        <span className="truncate text-meta text-white/75">{snippet(r)}</span>
                        <span className="text-micro text-ink-faint">{ago(r.at)}</span>
                      </span>
                    </button>
                    <button type="button" className={`${GHOST} ${SM}`} style={{ color: RED }} aria-label={`Suspend review of ${r.title} by @${r.username}`} onClick={() => void remove(r)}>Suspend review</button>
                    <button type="button" className={`${GHOST} ${SM}`} style={{ color: RED }} aria-label={`Delete review of ${r.title} by @${r.username}`} onClick={() => del(r)}>Delete</button>
                  </div>
                ))}
                {reviews?.length === 0 && <span className={`${SUB} border-t border-white/6 py-3.5`}>Nothing left to look at.</span>}
              </div>
            </div>
          </div>
        </section>

        <Apis section />
        </>
        )}
      </div>

      {drawer?.kind === 'user' && (
        <UserDrawer id={drawer.id} reviews={reviews} onClose={() => setDrawer(null)} onReview={review => setDrawer({ kind: 'review', review })}
                    onReset={reset} onSuspend={toggleSuspend} />
      )}
      {drawer?.kind === 'review' && (
        <ReviewDrawer r={drawer.review} onClose={() => setDrawer(null)} onRemove={() => void remove(drawer.review)} onDelete={() => del(drawer.review)}
                      onUser={() => setDrawer({ kind: 'user', id: drawer.review.user_id })} />
      )}
      {sure && <SureDialog sure={sure} onCancel={() => setSure(null)} onConfirm={() => { setSure(null); void sure.run(); }} />}
      {act && <ReasonDialog key={act.kind === 'suspend' ? act.user.id : act.review.id} act={act} onCancel={() => setAct(null)} onConfirm={confirm} />}
      {toast && <Toast text={toast.text} onUndo={toast.undo} ms={5000} onClose={() => setToast(null)} />}
    </div>
  );
}

// ------------------------------------------------------------------ stats

type ApiState = Record<string, Ping | 'busy' | undefined>;

function StatsRow({ stats, apis }: { stats: Stats | null; apis: { state: ApiState; at: Date | null } }) {
  const vals = PROVIDERS.map(p => apis.state[p.fn]);
  const health = vals.some(v => v === 'busy' || v === undefined) ? ['Checking…', GOLD]
    : vals.some(v => v !== 'busy' && !v?.ok) ? ['Problem', RED] : ['All healthy', MINT];
  const n = (x: number | undefined) => (x == null ? '–' : x.toLocaleString('en-GB'));
  const cols: { l: string; v: ReactNode; s: string; sc?: string }[] = [
    { l: 'Users', v: n(stats?.users), s: stats ? `+${stats.users_week} this week` : ' ', sc: MINT },
    { l: 'Shelf items', v: n(stats?.shelf_items), s: stats ? `across ${n(stats.shelves)} ${stats.shelves === 1 ? 'shelf' : 'shelves'}` : ' ' },
    { l: 'Public reviews', v: n(stats?.reviews), s: stats ? `${stats.reviews_week} this week` : ' ' },
    {
      l: 'Search APIs',
      v: <><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: health[1] }} /><span className="text-title">{health[0]}</span></>,
      s: apis.at ? `Checked ${time(apis.at)}` : 'Not checked yet'
    }
  ];
  return (
    <dl className="m-0 mb-8.5 grid grid-cols-2 gap-y-4 lg:grid-cols-4 lg:gap-y-0">
      {cols.map((c, i) => (
        <div key={c.l} className={`flex flex-col gap-1.5 px-6 py-1 ${i ? 'border-l border-white/7' : ''}`}>
          <dt className={LBL}>{c.l}</dt>
          <dd className="m-0 flex h-10 items-center gap-2.5 text-section font-extrabold tabular-nums">{c.v}</dd>
          <span className="text-meta font-bold" style={{ color: c.sc ?? 'var(--color-ink-muted)' }}>{c.s}</span>
        </div>
      ))}
    </dl>
  );
}

// ------------------------------------------------------------- search APIs

/** One ping state for the page: the stats row reads it, the section below drives it. */
const apiStore = { state: {} as ApiState, at: null as Date | null, subs: new Set<() => void>() };
const PING_EVERY_MS = 5 * 60_000;

async function pingAll() {
  if (PROVIDERS.some(p => apiStore.state[p.fn] === 'busy')) return;
  const bump = () => apiStore.subs.forEach(f => f());
  apiStore.state = Object.fromEntries(PROVIDERS.map(p => [p.fn, 'busy']));
  bump();
  await Promise.all(PROVIDERS.map(async p => {
    const r = await ping(p.fn);
    apiStore.state = { ...apiStore.state, [p.fn]: r };
    bump();
  }));
  apiStore.at = new Date();
  bump();
}

function useApis() {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force(x => x + 1);
    apiStore.subs.add(f);
    return () => void apiStore.subs.delete(f);
  }, []);
  return { state: apiStore.state, at: apiStore.at };
}

function Apis({ section, children }: { section?: boolean; children?: (a: ReturnType<typeof useApis>) => ReactNode }) {
  const apis = useApis();
  // the section owns the schedule: once on arrival, then every few minutes
  useEffect(() => {
    if (!section) return;
    void pingAll();
    const t = setInterval(() => void pingAll(), PING_EVERY_MS);
    return () => clearInterval(t);
  }, [section]);
  if (!section) return <>{children?.(apis)}</>;

  const busy = PROVIDERS.some(p => apis.state[p.fn] === 'busy');
  return (
    <section className={SEC} aria-labelledby="dv-api">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className={H2} id="dv-api">Search APIs</h2>
          <span className={SUB}>{apis.at ? `Last pinged ${time(apis.at)}, from our server` : 'Pinging…'}</span>
        </div>
        <button type="button" className={`${GHOST} ${MD}`} aria-disabled={busy} onClick={() => void pingAll()}>Ping all</button>
      </div>
      <div className="flex flex-col" aria-live="polite">
        {PROVIDERS.map(p => {
          const s = apis.state[p.fn];
          const c = s === 'busy' || !s ? 'rgba(255,255,255,.55)' : !s.ok ? RED : s.ms < 400 ? MINT : GOLD;
          return (
            <div key={p.fn} className={`${LI} py-4`}>
              <span className="w-35 text-body font-extrabold">{p.name}</span>
              <span className="flex w-30 items-center gap-2 text-meta text-white/65"><K type={p.type} />{KIND[p.type]}s</span>
              <span className="flex flex-1 items-center gap-2.5 text-meta font-bold" style={{ color: c }}>
                {s === 'busy'
                  ? <><span aria-hidden className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" />Pinging…</>
                  : <><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: c }} />{s ? s.text : 'Not pinged yet'}</>}
              </span>
              <span className="text-meta text-ink-faint">{p.host}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ------------------------------------------------------- maintenance + banner

function Ops({ say }: { say: Say }) {
  const [saved, setSaved] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    fetchSettings().then(s => { setSaved(s); setDraft(s); }).catch(() => {});
  }, []);
  if (!saved || !draft) return <section className={SEC}><h2 className={H2}>Maintenance and banner</h2><span className={SUB}>Loading…</span></section>;

  const set = (patch: Partial<Settings>) => setDraft({ ...draft, ...patch });
  const dirty = (Object.keys(saved) as (keyof Settings)[]).some(k => saved[k] !== draft[k]);
  const verOk = VERSION_RE.test(draft.min_version.trim());
  const cant = !dirty || !verOk || saving;
  const tone = TONES.find(t => t[0] === draft.banner_tone) ?? TONES[0];

  const save = async () => {
    if (cant) return;
    setSaving(true);
    try {
      await saveSettings(draft);
      setSaved(draft);
      void refreshStatus();
      say('Saved. Every app picks it up within about 15 seconds.');
    } catch (e) {
      say((e as { message?: string }).message || 'Couldn’t save. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={SEC} aria-labelledby="dv-mb">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className={H2} id="dv-mb">Maintenance and banner</h2>
          <span className={SUB}>Every app picks these up within about 15 seconds.</span>
        </div>
        <div className="flex items-center gap-3.5">
          {dirty && <span className="text-meta font-bold text-gold">Unsaved changes</span>}
          <button type="button" className={`${MAIN} ${MD}`} aria-disabled={cant} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-2 lg:gap-14">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-0.75">
              <span className="text-body font-extrabold">Maintenance mode</span>
              <span className={SUB}>Locks the app for everyone except dev accounts.</span>
            </div>
            <Switch on={draft.maintenance} label="Maintenance mode" onChange={v => set({ maintenance: v })} />
          </div>
          {draft.maintenance && !saved.maintenance && (
            <span className="text-meta font-bold text-coral-soft">On after you save. People using the app will see the maintenance screen.</span>
          )}
          <label className="flex flex-col gap-2">
            <span className={LBL}>Message</span>
            <textarea className={`${FIELD} resize-y py-2.75 leading-[1.55]`} rows={2} value={draft.maintenance_msg}
                      onChange={e => set({ maintenance_msg: e.target.value })} />
          </label>
          <label className="flex max-w-55 flex-col gap-2">
            <span className={LBL}>Minimum desktop version</span>
            <input className={`${FIELD} h-10.5 font-mono text-meta`} value={draft.min_version} aria-invalid={!verOk} aria-describedby="dv-verh"
                   onChange={e => set({ min_version: e.target.value })} />
          </label>
          <span id="dv-verh" className={`-mt-2 text-meta ${verOk ? 'text-ink-muted' : 'text-coral-soft'}`}>
            {verOk ? 'Older desktop builds are asked to update before they can sign in.' : 'Use three numbers, like 0.4.2.'}
          </span>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-0.75">
              <span className="text-body font-extrabold">Global banner</span>
              <span className={SUB}>Shows above Home for everyone until they close it.</span>
            </div>
            <Switch on={draft.banner_on} label="Global banner" onChange={v => set({ banner_on: v })} />
          </div>
          <div className="flex flex-col gap-2">
            <span className={LBL}>Tone</span>
            <div role="radiogroup" aria-label="Banner tone" className="flex gap-0.5 self-start rounded-control bg-white/5 p-0.75">
              {TONES.map(([k, l, bg, fg]) => (
                <button key={k} type="button" role="radio" aria-checked={draft.banner_tone === k} onClick={() => set({ banner_tone: k })}
                        className="h-7.5 cursor-pointer rounded-control px-3.25 text-meta font-bold"
                        style={draft.banner_tone === k ? { background: bg, color: fg } : { color: 'var(--color-ink-muted)' }}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          <label className="flex flex-col gap-2">
            <span className={LBL}>Announcement</span>
            <input className={`${FIELD} h-10.5`} maxLength={200} value={draft.banner_text} onChange={e => set({ banner_text: e.target.value })} />
          </label>
          <div className="flex flex-col gap-2 transition-opacity" style={{ opacity: draft.banner_on ? 1 : 0.45 }}>
            <span className={LBL}>Preview</span>
            <div className="flex items-center gap-2.5 rounded-control px-3.5 py-2.5 text-meta font-semibold" style={{ background: tone[2], color: tone[3] }}>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: tone[3] }} />
              <span className="flex-1 text-white">{draft.banner_text.trim() || 'Write the announcement above.'}</span>
              <span aria-hidden className="opacity-60">✕</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ drawers

function Panel({ label, title, onClose, children, foot }: { label: string; title: string; onClose: () => void; children: ReactNode; foot: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLButtonElement>('[data-close]')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-60 bg-scrim/60 motion-safe:animate-[stFade_.18s_ease-out_both]" onClick={onClose} />
      <aside ref={box} role="dialog" aria-modal="true" aria-label={title}
             className="fixed inset-y-0 right-0 z-61 flex w-130 max-w-full flex-col border-l border-white/10 bg-panel motion-safe:animate-[dvSlide_.26s_cubic-bezier(.2,.8,.2,1)_both]">
        <div className="flex items-center justify-between gap-3 border-b border-white/7 px-6.5 py-4.5">
          <span className="text-meta font-extrabold text-ink-muted">{label}</span>
          <button type="button" data-close onClick={onClose} aria-label="Close"
                  className="h-9 w-9 cursor-pointer rounded-control text-body text-white/70 hover:bg-white/7 hover:text-ink">✕</button>
        </div>
        <div className="flex-1 overflow-y-auto px-6.5 pb-6 pt-1.5 scrollbar-thin [&>*+*]:border-t [&>*+*]:border-white/7">{children}</div>
        <div className="flex gap-2.5 border-t border-white/7 px-6.5 py-4">{foot}</div>
      </aside>
    </>
  );
}

const DSec = ({ children, row }: { children: ReactNode; row?: boolean }) => (
  <div className={`flex gap-3 py-5 ${row ? 'flex-row items-center gap-4' : 'flex-col'}`}>{children}</div>
);

function Meta({ rows }: { rows: [string, ReactNode, string?][] }) {
  return (
    <dl className="m-0 grid grid-cols-[150px_1fr] gap-x-4 gap-y-2.5 text-meta">
      {rows.map(([l, v, c]) => (
        <div key={l} className="contents">
          <dt className="text-white/50">{l}</dt>
          <dd className="m-0 min-w-0 break-words font-semibold" style={{ color: c }}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const VIS: Record<string, string> = { public: 'Public', friends: 'Friends only', private: 'Private' };

function UserDrawer({ id, reviews, onClose, onReview, onReset, onSuspend }: {
  id: string; reviews: Review[] | null; onClose: () => void; onReview: (r: Review) => void;
  onReset: (u: { id: string; username: string }, done?: () => void) => void;
  onSuspend: (u: { id: string; username: string; suspended: boolean }, done?: () => void) => Promise<void>;
}) {
  const [u, setU] = useState<UserDetail | null | 'error'>(null);
  const load = useCallback(() => fetchUser(id).then(d => setU(d ?? 'error')).catch(() => setU('error')), [id]);
  useEffect(() => { void load(); }, [load]);

  if (u === null || u === 'error') {
    return (
      <Panel label="ACCOUNT" title="Account" onClose={onClose} foot={null}>
        <DSec><span className={SUB}>{u === 'error' ? 'Couldn’t load this account.' : 'Loading…'}</span></DSec>
      </Panel>
    );
  }
  const asReview = (r: UserDetail['reviews'][number]): Review =>
    reviews?.find(x => x.id === r.id) ?? {
      ...r, user_id: u.id, username: u.username, color: u.color, avatar: u.avatar, visibility: u.visibility,
      year: null, spoiler: false, reports: u.reports.length ? NaN : 0
    };
  return (
    <Panel label="ACCOUNT" title={`@${u.username}`} onClose={onClose}
           foot={<>
             <button type="button" className={`${GHOST} ${MD}`} onClick={() => onReset(u, () => void load())}>Reset profile</button>
             {!u.dev && (
               <button type="button" className={`${GHOST} ${MD}`} style={{ color: u.suspended ? MINT : RED }}
                       onClick={() => void onSuspend({ ...u, suspended: !!u.suspended }, () => void load())}>
                 {u.suspended ? 'Unsuspend' : 'Suspend'}
               </button>
             )}
           </>}>
      <DSec row>
        <Av name={u.username} avatar={u.avatar} color={u.color} size={64} />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="flex items-center gap-2 text-[22px] font-extrabold">
            @{u.username}{u.suspended && <Tag red>Suspended</Tag>}{u.dev && <Tag>Dev</Tag>}
          </span>
          <span className={SUB}>{u.bio || 'No bio.'}</span>
        </div>
      </DSec>
      <DSec>
        <div className="grid grid-cols-4 gap-2">
          {([['Ratings', u.ratings], ['Shelf items', u.shelf_items], ['Friends', u.friends], ['Reviews', u.reviews.length]] as const).map(([l, v]) => (
            <div key={l} className="flex flex-col gap-0.75 text-[13px] text-white/55">
              <span className="text-[22px] font-extrabold text-white tabular-nums">{v}</span>{l}
            </div>
          ))}
        </div>
      </DSec>
      <DSec>
        <Meta rows={[
          ['Email', u.email],
          ['Joined', day(u.joined)],
          ['Last active', u.last_active ? ago(u.last_active) : 'Never'],
          ['Profile visibility', VIS[u.visibility] ?? u.visibility],
          ['Signed-in devices', u.devices],
          ['Status', u.suspended ? `Suspended · ${u.suspended.reason}` : 'Active', u.suspended ? RED : MINT]
        ]} />
      </DSec>
      <DSec>
        <span className={LBL}>Favourites</span>
        <div className="flex flex-wrap gap-x-4.5 gap-y-2">
          {u.favourites.map((f, i) => <span key={i} className="flex items-center gap-2 text-[14px] font-bold"><K type={f.type} />{f.title}</span>)}
          {!u.favourites.length && <span className={SUB}>None picked.</span>}
        </div>
      </DSec>
      <DSec>
        <span className={LBL}>Shelves</span>
        <div className="flex flex-col">
          {u.shelves.map((s, i) => (
            <div key={i} className="flex items-center justify-between gap-4 py-1.75 text-[14px]">
              <span className="font-bold">{s.name}{s.private && <span className="font-normal text-white/45"> · private</span>}</span>
              <span className="text-white/50">{s.items} {s.items === 1 ? 'item' : 'items'}</span>
            </div>
          ))}
          {!u.shelves.length && <span className={SUB}>No shelves.</span>}
        </div>
      </DSec>
      <DSec>
        <span className={LBL}>Public reviews</span>
        <div className="flex flex-col">
          {u.reviews.map(r => (
            <button key={r.id} type="button" onClick={() => onReview(asReview(r))}
                    className={`${OPEN} flex-col items-start gap-1 border-t border-white/6 py-2.5 first:border-t-0`}>
              <span className="flex items-center gap-2 text-[14px]">
                <span className="nm font-extrabold">{r.title}</span><K type={r.type} />
                <span className="text-[13px]" style={{ color: GOLD }}>{stars(r.rating)}</span>
              </span>
              <span className="line-clamp-1 text-[13px] text-white/65">{snippet(r)}</span>
            </button>
          ))}
          {!u.reviews.length && <span className={SUB}>No public reviews.</span>}
        </div>
      </DSec>
      <DSec>
        <span className={LBL}>Reports against this account</span>
        {u.reports.length ? (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[14px]">
            {Object.entries(reportCounts(u.reports.map(r => r.reason))).map(([k, n]) => (
              <li key={k}><span className="font-bold">{REASON_LABEL[k as ReasonKey]}</span> <span style={{ color: GOLD }}>× {n}</span></li>
            ))}
            <li className="text-white/50">Latest {ago(u.reports[0].at)} · {u.reports.filter(r => r.status === 'open').length} still open</li>
          </ul>
        ) : <span className="text-[14px]" style={{ color: MINT }}>None.</span>}
      </DSec>
    </Panel>
  );
}

function ReviewDrawer({ r, onClose, onRemove, onDelete, onUser }: { r: Review; onClose: () => void; onRemove: () => void; onDelete: () => void; onUser: () => void }) {
  return (
    <Panel label="PUBLIC REVIEW" title={`Review of ${r.title}`} onClose={onClose}
           foot={<>
             <button type="button" className={`${GHOST} ${MD}`} style={{ color: RED }} onClick={onRemove}>Suspend review</button>
             <button type="button" className={`${GHOST} ${MD}`} style={{ color: RED }} onClick={onDelete}>Delete</button>
             <button type="button" className={`${GHOST} ${MD}`} onClick={onUser}>Open @{r.username}</button>
           </>}>
      <DSec>
        <span className="text-[26px] font-extrabold tracking-[-0.01em]">{r.title}</span>
        <span className="flex items-center gap-2.5 text-[14px] text-white/65">
          <K type={r.type} />{KIND[r.type]}{r.year ? ` · ${r.year}` : ''}
          <span className="text-[16px] tracking-[1px]" style={{ color: GOLD }}>{stars(r.rating)}</span>
        </span>
        <button type="button" onClick={onUser} className={`${OPEN} mt-1 flex-none gap-2.5`}>
          <Av name={r.username} avatar={r.avatar} color={r.color} size={28} />
          <span className="nm text-[14px] font-extrabold">@{r.username}</span>
          <span className="text-[13px] text-white/50">{ago(r.at)}</span>
        </button>
      </DSec>
      <DSec>
        {r.headline && <span className="text-[18px] font-extrabold">{r.headline}</span>}
        {r.body && <p className="m-0 whitespace-pre-wrap text-[15px] leading-[1.7] text-white/85">{r.body}</p>}
      </DSec>
      <DSec>
        <Meta rows={[
          ['Spoilers', r.spoiler ? 'Marked as spoilers' : 'Not marked'],
          ['Reports', Number.isNaN(r.reports) ? 'See the account' : r.reports, r.reports > 0 ? GOLD : undefined],
          ['Visibility', VIS[r.visibility] ?? r.visibility]
        ]} />
      </DSec>
    </Panel>
  );
}

// ------------------------------------------------------------------ are you sure

function SureDialog({ sure, onCancel, onConfirm }: { sure: Sure; onCancel: () => void; onConfirm: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Cancel takes focus: Enter on a destructive dialog should not destroy anything
    box.current?.querySelector<HTMLButtonElement>('[data-cancel]')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onCancel(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel]);
  return (
    <>
      <div className="fixed inset-0 z-70 bg-scrim/60 motion-safe:animate-[stFade_.18s_ease-out_both]" onClick={onCancel} />
      <div ref={box} role="alertdialog" aria-modal="true" aria-labelledby="dv-sure-t" aria-describedby="dv-sure-b"
           className="fixed left-1/2 top-12 z-71 flex w-110 max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col gap-4 rounded-panel border border-white/12 bg-raised px-7 py-6.5 shadow-lifted motion-safe:animate-[stIn_.2s_ease-out_both]">
        <h2 id="dv-sure-t" className="m-0 text-title font-extrabold">{sure.title}</h2>
        <p id="dv-sure-b" className="m-0 text-meta leading-[1.55] text-white/65">{sure.body}</p>
        <div className="flex justify-end gap-2.5">
          <button type="button" data-cancel className={`${GHOST} ${MD}`} onClick={onCancel}>Cancel</button>
          <button type="button" className={`${BTN} ${MD} bg-coral-soft text-ink-inverse hover:bg-coral-hover`} onClick={onConfirm}>{sure.go}</button>
        </div>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ reason dialog

function ReasonDialog({ act, onCancel, onConfirm }: { act: Act; onCancel: () => void; onConfirm: (a: Act, why: string, note: string) => void }) {
  const counts = act.counts;
  const suggested = counts ? topReason(counts) : 'guidelines';
  const [picked, setPicked] = useState<ReasonKey | null>(null);
  const [note, setNote] = useState('');
  const reason = picked ?? suggested; // follows the suggestion until the dev picks one
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onCancel(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel]);

  const sus = act.kind === 'suspend';
  const who = sus ? act.user.username : act.review.username;
  const n = counts?.[suggested] ?? 0;
  const label = REASON_LABEL[reason];
  const message = `${sus ? 'Your RateAnything account was suspended for: ' : `Your review of ${act.review.title} was suspended for: `}${label}.${note.trim() ? ` ${note.trim()}` : ''} Think we got it wrong? Email ${CONTACT}.`;

  return (
    <>
      <div className="fixed inset-0 z-70 bg-scrim/60 motion-safe:animate-[stFade_.18s_ease-out_both]" onClick={onCancel} />
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="dv-act-t"
           className="fixed left-1/2 top-12 z-71 flex max-h-[calc(100vh-96px)] w-130 max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col gap-4 overflow-y-auto rounded-panel border border-white/12 bg-raised px-7 py-6.5 shadow-lifted motion-safe:animate-[stIn_.2s_ease-out_both]">
        <div className="flex flex-col gap-1.5">
          <h2 id="dv-act-t" className="m-0 text-title font-extrabold">{sus ? `Suspend @${who}?` : 'Suspend this review?'}</h2>
          <span className="text-meta leading-[1.55] text-white/65">
            {sus ? 'They’ll be signed out everywhere and can’t sign in until you unsuspend them. Their data is kept.'
              : act.review.reposted
                ? `@${who} already fixed and reposted this once, so this time it stays hidden. For anything worse, delete it instead.`
                : `@${who}’s review of ${act.review.title} is hidden until they edit it. They get one repost. Their rating stays.`}
          </span>
        </div>
        <div role="radiogroup" aria-label="Reason" className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-4">
            <span className={LBL}>Reason</span>
            <span className="text-micro text-ink-muted">
              {!counts ? 'Checking reports…' : n ? `Picked from reports: ${REASON_LABEL[suggested]} (${n} ${n === 1 ? 'report' : 'reports'})` : 'No reports, so it starts on the general reason.'}
            </span>
          </div>
          {REASONS.map(([k, l]) => {
            const on = reason === k, c = counts?.[k] ?? 0;
            return (
              <button key={k} type="button" role="radio" aria-checked={on} onClick={() => setPicked(k)}
                      className="flex cursor-pointer items-center gap-3 rounded-card border px-3 py-2.5 text-left text-meta font-semibold"
                      style={{ borderColor: on ? 'rgba(255,255,255,.45)' : 'rgba(255,255,255,.1)', background: on ? 'rgba(255,255,255,.05)' : 'transparent' }}>
                <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2" style={{ borderColor: on ? 'var(--color-coral)' : 'rgba(255,255,255,.35)' }}>
                  <span className="h-1.75 w-1.75 rounded-full" style={{ background: on ? 'var(--color-coral)' : 'transparent' }} />
                </span>
                <span className="flex-1">{l}</span>
                {c > 0 && <span className="text-micro font-bold text-gold">{c} {c === 1 ? 'report' : 'reports'}</span>}
              </button>
            );
          })}
        </div>
        <label className="flex flex-col gap-1.5">
          <span className={LBL}>Add a note for them (optional)</span>
          <textarea className={`${FIELD} resize-y py-2.75 leading-[1.55]`} rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)}
                    placeholder="e.g. Mark spoilers next time and you’re welcome back." />
        </label>
        <div className="flex flex-col gap-1">
          <span className={LBL}>They’ll get</span>
          <span className="text-meta leading-[1.55] text-white/70">{message}</span>
        </div>
        <div className="flex justify-end gap-2.5">
          <button type="button" className={`${GHOST} ${MD}`} onClick={onCancel}>Cancel</button>
          <button type="button" className={`${MAIN} ${MD}`} onClick={() => onConfirm(act, label, note)}>{sus ? `Suspend @${who}` : 'Suspend review'}</button>
        </div>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ small parts

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
            className="relative h-6.5 w-11 shrink-0 cursor-pointer rounded-full transition-colors"
            style={{ background: on ? 'var(--color-coral)' : 'rgba(255,255,255,.18)' }}>
      <span className="absolute left-0.75 top-0.75 h-5 w-5 rounded-full bg-white transition-transform duration-200 ease-out motion-reduce:transition-none"
            style={{ transform: on ? 'translateX(18px)' : 'none' }} />
    </button>
  );
}

function Av({ name, avatar, color, size = 38 }: { name: string; avatar: string | null; color: string | null; size?: number }) {
  return (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded-full font-extrabold text-ink-inverse"
          style={{ width: size, height: size, fontSize: size * 0.4, background: avatar ? `url(${avatar}) center/cover no-repeat` : color ?? 'var(--color-games)' }}>
      {!avatar && name.slice(0, 1).toUpperCase()}
    </span>
  );
}

const K = ({ type }: { type: keyof typeof KC }) => <span aria-hidden className="h-1.75 w-1.75 shrink-0 rounded-xs" style={{ background: KC[type] }} />;

const Tag = ({ children, red }: { children: ReactNode; red?: boolean }) => (
  <span className="rounded-control bg-white/8 px-1.75 py-0.5 text-micro font-extrabold" style={{ color: red ? RED : 'rgba(255,255,255,.75)' }}>{children}</span>
);

/** The review's own title in quotes, then its text, on one line. */
const snippet = (r: { headline?: string | null; body: string | null }) =>
  [r.headline && `“${r.headline}”`, r.body].filter(Boolean).join(' · ');
const month = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const time = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
