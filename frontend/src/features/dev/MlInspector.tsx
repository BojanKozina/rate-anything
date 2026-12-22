import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { MEDIUM_HEX, MEDIUM_NAME } from '@/features/discover/api';
import type { MediaType } from '@/features/library/labels';
import { exportMlDebugReport } from './mlReport';

type EmbedStatus = { total: number; embedded: number; with_hint: number; with_feel?: number };

// one pass: feel lines + book themes via local Ollama, then the 384D refresh
const LOCAL_FEEL_CMD = 'ml\\weekly.cmd';
type AiStatus = { pending: number; last_run: string | null };

type MediaSearchHit = {
  id: number;
  name: string;
  media_type: MediaType;
  external_source: string;
  external_rating: number | null;
  summary: string | null;
};

type StoredTheme = {
  name: string;
  accuracy: number;
  idf: number;
};

type RidgeAttribution = {
  theme: string;
  textScore: number;
  topTokens: { token: string; weight: number }[];
};

type Neighbor = {
  mediaId: number;
  title: string;
  kind: MediaType;
  match: number;
  reason: string;
};

export function MlInspector() {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<MediaSearchHit[]>([]);
  const [selected, setSelected] = useState<MediaSearchHit | null>(null);
  const [themes, setThemes] = useState<StoredTheme[]>([]);
  const [ridge, setRidge] = useState<RidgeAttribution[]>([]);
  const [neighbors, setNeighbors] = useState<Neighbor[]>([]);
  const [neighborFilter, setNeighborFilter] = useState<'all' | MediaType>('all');
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [embedStatus, setEmbedStatus] = useState<EmbedStatus | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [backfilling, setBackfilling] = useState(false);
  const [embedErr, setEmbedErr] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [cmdCopied, setCmdCopied] = useState(false);
  const stopRef = useRef(false);

  const copyFeelCmd = async () => {
    try {
      await navigator.clipboard.writeText(LOCAL_FEEL_CMD);
      setCmdCopied(true);
      setTimeout(() => setCmdCopied(false), 2000);
    } catch {
      // Ignore clipboard failures outside secure contexts.
    }
  };

  const exportReport = async (mode: 'copy' | 'save') => {
    if (exporting) return;
    setExporting(true);
    setExportNotice(null);
    try {
      const msg = await exportMlDebugReport(mode, {
        includeEmbedStatus: true,
        embedStatus,
        selected,
        themes,
        ridge
      });
      setExportNotice(msg);
      setTimeout(() => setExportNotice(null), 2500);
    } catch (e) {
      setExportNotice(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const loadEmbedStatus = useCallback(async () => {
    const { data, error } = await supabase.rpc('dev_embedding_status');
    if (!error && data) setEmbedStatus(data as EmbedStatus);
    const ai = await supabase.rpc('dev_ai_tag_status');
    if (!ai.error && ai.data) setAiStatus(ai.data as AiStatus);
  }, []);

  useEffect(() => {
    void loadEmbedStatus();
    return () => {
      stopRef.current = true;
    };
  }, [loadEmbedStatus]);

  const runBackfill = async () => {
    if (backfilling) {
      stopRef.current = true;
      setBackfilling(false);
      return;
    }
    stopRef.current = false;
    setBackfilling(true);
    setEmbedErr(null);
    try {
      let retries = 0;
      while (!stopRef.current) {
        const { data, error } = await supabase.functions.invoke('discover-pull', {
          body: { action: 'backfill_embeddings', limit: 2 }
        });
        if (error) {
          let status = 0;
          let detail = error.message ?? 'Backfill call failed';
          const ctx = (error as { context?: Response }).context;
          if (ctx) {
            status = ctx.status;
            try {
              const txt = await ctx.text();
              if (txt) detail = `${ctx.status}: ${txt}`;
            } catch {
              // ignore unreadable body
            }
          }
          if ((status === 546 || status >= 500) && retries < 4) {
            retries += 1;
            await new Promise(r => setTimeout(r, 2500));
            continue;
          }
          setEmbedErr(detail);
          break;
        }
        retries = 0;
        await loadEmbedStatus();
        const res = (data ?? {}) as { processed?: number; more?: boolean };
        if (!res.more) break;
        await new Promise(r => setTimeout(r, 250));
      }
    } finally {
      setBackfilling(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const trimmed = query.trim();
    const timer = setTimeout(async () => {
      const q = supabase
        .from('media')
        .select('id, name, media_type, external_source, external_rating, summary')
        .limit(14);
      const { data } = trimmed
        ? await q.ilike('name', `%${trimmed}%`).order('external_rating', { ascending: false, nullsFirst: false })
        : await q.not('svd', 'is', null).order('id', { ascending: true });
      if (cancelled || !data) return;
      const rows = data as MediaSearchHit[];
      setHits(rows);
      if (!selected && rows.length) setSelected(rows[0]);
    }, trimmed ? 180 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setLoadingDetail(true);

    void Promise.all([
      supabase
        .from('media_themes')
        .select('accuracy, themes(name, idf)')
        .eq('media_id', selected.id),
      supabase.rpc('recommendations_for', {
        seed_id: selected.id,
        media: neighborFilter,
        want: 6
      }),
      supabase.functions
        .invoke('discover-pull', { body: { action: 'inspect', mediaId: selected.id } })
        .catch(() => ({ data: null, error: null }))
    ]).then(([themeRes, recRes, inspRes]) => {
      if (cancelled) return;
      const parsedThemes = ((themeRes.data ?? []) as unknown as {
        accuracy: number;
        themes: { name: string; idf: number | null } | { name: string; idf: number | null }[] | null;
      }[])
        .map(r => {
          const t = Array.isArray(r.themes) ? r.themes[0] : r.themes;
          return t?.name
            ? { name: t.name, accuracy: Number(r.accuracy ?? 0), idf: Number(t.idf ?? 1) }
            : null;
        })
        .filter((x): x is StoredTheme => x !== null)
        .sort((a, b) => b.accuracy - a.accuracy);
      setThemes(parsedThemes);

      const parsedRecs = ((recRes.data ?? []) as Record<string, unknown>[]).map(r => ({
        mediaId: Number(r.media_id),
        title: String(r.title ?? ''),
        kind: r.kind as MediaType,
        match: Number(r.match ?? 0),
        reason: String(r.reason ?? '')
      }));
      setNeighbors(parsedRecs);

      const rAttr = (inspRes.data as { ridge?: RidgeAttribution[] } | null)?.ridge ?? [];
      setRidge(Array.isArray(rAttr) ? rAttr : []);
      setLoadingDetail(false);
    });

    return () => {
      cancelled = true;
    };
  }, [neighborFilter, selected]);

  return (
    <div className="space-y-6 border-t border-white/8 pt-7">
      {/* 384D pgvector neural embedding + feel-line backfill bar */}
      <div className="space-y-3 rounded-card border border-white/10 bg-panel px-5 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="text-body font-extrabold text-white">
                384D Neural Embeddings &amp; Feel Lines
              </span>
              {embedStatus && (
                <span className="text-micro tabular-nums text-white/60">
                  {embedStatus.embedded.toLocaleString()} / {embedStatus.total.toLocaleString()} embedded ·{' '}
                  {embedStatus.with_feel != null
                    ? `${embedStatus.with_feel.toLocaleString()} / ${embedStatus.total.toLocaleString()} with feel lines · `
                    : ''}
                  {embedStatus.with_hint.toLocaleString()} hints
                </span>
              )}
            </div>
            {embedStatus && embedStatus.total > 0 && (
              <div className="grid max-w-xl grid-cols-1 gap-1.5 sm:grid-cols-2">
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-mint transition-[width] duration-300"
                    style={{
                      width: `${Math.min(100, Math.round((embedStatus.embedded / embedStatus.total) * 100))}%`
                    }}
                  />
                </div>
                {embedStatus.with_feel != null && (
                  <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-coral transition-[width] duration-300"
                      style={{
                        width: `${Math.min(100, Math.round((embedStatus.with_feel / embedStatus.total) * 100))}%`
                      }}
                    />
                  </div>
                )}
              </div>
            )}
            {embedErr && <p className="text-micro text-coral-soft">{embedErr}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={() => void exportReport('copy')}
              className="h-9 shrink-0 cursor-pointer rounded-control border border-white/14 bg-raised px-3.5 text-meta font-semibold text-white transition-colors hover:border-white/30 disabled:cursor-default disabled:opacity-45"
            >
              {exporting ? 'Exporting…' : exportNotice ?? 'Copy ML report'}
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void exportReport('save')}
              className="h-9 shrink-0 cursor-pointer rounded-control border border-white/14 bg-panel px-3 text-meta font-semibold text-white/80 transition-colors hover:border-white/30 hover:text-white disabled:cursor-default disabled:opacity-45"
            >
              Save .md
            </button>
            <button
              type="button"
              onClick={() => void runBackfill()}
              disabled={embedStatus ? embedStatus.embedded >= embedStatus.total : false}
              className="h-9 shrink-0 cursor-pointer rounded-control bg-coral px-4 text-meta font-bold text-ink-inverse transition-colors hover:bg-coral-hover disabled:cursor-default disabled:opacity-45"
            >
              {backfilling
                ? 'Pause backfill'
                : embedStatus && embedStatus.embedded >= embedStatus.total
                  ? 'All embedded'
                  : 'Embed remaining catalog'}
            </button>
          </div>
        </div>

        {embedStatus && embedStatus.with_feel != null && (() => {
          const missingFeel = Math.max(0, embedStatus.total - embedStatus.with_feel);
          const missingEmb = Math.max(0, embedStatus.total - embedStatus.embedded);
          const pending = aiStatus?.pending ?? missingFeel;
          const days = aiStatus?.last_run ? Math.floor((Date.now() - Date.parse(aiStatus.last_run)) / 86_400_000) : null;
          // worth a GPU run once a handful has piled up, or anything has waited a week
          const shouldRun = pending >= 10 || missingEmb >= 25 || (pending > 0 && (days == null || days >= 7));
          const allGood = pending === 0 && missingEmb === 0;
          const since = days == null ? 'never run' : days === 0 ? 'last run today' : `last run ${days} day${days === 1 ? '' : 's'} ago`;
          return (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-2.5">
              <div className="min-w-0 flex-1 space-y-1">
                <p className={`text-micro font-semibold ${shouldRun ? 'text-coral' : allGood ? 'text-mint' : 'text-white/65'}`}>
                  {allGood
                    ? `Everything is tagged and embedded (${since}). No run needed.`
                    : shouldRun
                      ? `Good time to run: ${pending.toLocaleString()} titles waiting for AI tags, ${missingEmb.toLocaleString()} for embeddings (${since}). Run it when you're not gaming:`
                      : `${pending.toLocaleString()} titles waiting (${since}). Can wait for next week:`}
                </p>
                {!allGood && (
                  <code className="block truncate rounded-control border border-white/8 bg-sunk px-2.5 py-1 font-mono text-[11px] text-white/75">
                    {LOCAL_FEEL_CMD}
                  </code>
                )}
              </div>
              {!allGood && (
                <button
                  type="button"
                  onClick={() => void copyFeelCmd()}
                  className="h-8 shrink-0 cursor-pointer rounded-control border border-white/14 bg-raised px-3 text-micro font-semibold text-white transition-colors hover:border-white/30"
                >
                  {cmdCopied ? 'Copied' : 'Copy command'}
                </button>
              )}
            </div>
          );
        })()}
      </div>

      <div className="grid grid-cols-[240px_minmax(0,1fr)] gap-6 xl:grid-cols-[300px_minmax(0,1fr)] xl:gap-10">
      {/* Left title browser */}
      <div className="flex flex-col gap-3">
        <label className="text-meta font-bold text-ink-muted" htmlFor="ml-search">
          Inspect catalog item
        </label>
        <input
          id="ml-search"
          type="search"
          placeholder="Search any game, movie, book…"
          value={query}
          onChange={e => setQuery(e.target.value)}
          className="h-10 rounded-control border border-white/16 bg-sunk px-3 text-body text-ink outline-none focus:border-coral focus:shadow-ring"
        />
        <div className="flex max-h-[620px] flex-col divide-y divide-white/6 overflow-y-auto rounded-card border border-white/10 bg-panel">
          {hits.map(h => {
            const on = selected?.id === h.id;
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => setSelected(h)}
                className={`flex cursor-pointer flex-col gap-0.5 px-3.5 py-2.5 text-left transition-colors ${
                  on ? 'bg-white/10' : 'hover:bg-white/5'
                }`}
              >
                <span className="truncate text-meta font-bold text-white">{h.name}</span>
                <span className="flex items-center gap-2 text-micro text-white/55">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: MEDIUM_HEX[h.media_type] }}
                  />
                  {MEDIUM_NAME[h.media_type]} · {h.external_source}
                </span>
              </button>
            );
          })}
          {hits.length === 0 && (
            <span className="p-4 text-meta text-white/50">No matching catalog rows.</span>
          )}
        </div>
      </div>

      {/* Right inspector */}
      {selected ? (
        <div className="min-w-0 space-y-7">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ background: MEDIUM_HEX[selected.media_type] }}
                />
                <h2 className="m-0 text-title font-extrabold text-white">{selected.name}</h2>
              </div>
              <p className="mt-1 text-micro text-white/55">
                id #{selected.id} · source: {selected.external_source}
                {selected.external_rating != null ? ` · external score ${Math.round(selected.external_rating)}` : ''}
              </p>
            </div>
            {loadingDetail && <span className="text-micro text-white/45">Loading model data…</span>}
          </div>

          {selected.summary && (
            <p className="rounded-card border border-white/10 bg-panel p-4 text-meta leading-relaxed text-white/75">
              {selected.summary}
            </p>
          )}

          {/* 1. Canonical theme vector */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 xl:gap-8">
            <section className="space-y-3 rounded-card border border-white/10 bg-panel p-5">
              <div className="flex items-baseline justify-between">
                <h3 className="m-0 text-body font-extrabold text-white">Canonical 84-Theme Vector</h3>
                <span className="text-micro text-white/45">accuracy · IDF</span>
              </div>
              {themes.length > 0 ? (
                <div className="space-y-2.5">
                  {themes.map(t => (
                    <div key={t.name} className="space-y-1">
                      <div className="flex justify-between text-micro">
                        <span className="font-semibold text-white/85">{t.name}</span>
                        <span className="tabular-nums text-white/55">
                          {(t.accuracy * 100).toFixed(0)}% · idf {t.idf.toFixed(2)}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-coral"
                          style={{ width: `${Math.min(100, Math.round(t.accuracy * 100))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-meta text-white/50">No theme scores stored on this row.</p>
              )}
            </section>

            {/* 2. Live TF-IDF Ridge attribution */}
            <section className="space-y-3 rounded-card border border-white/10 bg-panel p-5">
              <div className="flex items-baseline justify-between">
                <h3 className="m-0 text-body font-extrabold text-white">TF-IDF Ridge Text Tokens</h3>
                <span className="text-micro text-white/45">word weights from summary</span>
              </div>
              {ridge.length > 0 ? (
                <div className="space-y-3">
                  {ridge.slice(0, 6).map(r => (
                    <div key={r.theme} className="border-t border-white/6 pt-2 first:border-0 first:pt-0">
                      <div className="flex justify-between text-micro font-bold text-white/90">
                        <span>{r.theme}</span>
                        <span className="tabular-nums text-mint">{(r.textScore * 100).toFixed(0)}% text signal</span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {r.topTokens.map(tok => (
                          <span
                            key={tok.token}
                            className={`rounded-control border px-2 py-0.5 text-micro tabular-nums ${
                              tok.weight >= 0
                                ? 'border-mint/25 bg-mint/10 text-mint'
                                : 'border-coral-soft/25 bg-coral-soft/10 text-coral-soft'
                            }`}
                          >
                            {tok.token} ({tok.weight >= 0 ? '+' : ''}
                            {tok.weight.toFixed(2)})
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-meta text-white/50">
                  Deploy `discover-pull` to inspect live Ridge n-gram token attributions for any item.
                </p>
              )}
            </section>
          </div>

          {/* 3. Nearest SVD + Theme neighbors */}
          <section className="space-y-3 rounded-card border border-white/10 bg-panel p-5">
            <div className="flex items-center justify-between gap-4">
              <h3 className="m-0 text-body font-extrabold text-white">
                Nearest Neighbors (Neural + Theme IDF + 64D LSA)
              </h3>
              <div className="flex gap-1.5">
                {(['all', 'game', 'movie', 'book'] as const).map(f => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setNeighborFilter(f)}
                    className={`cursor-pointer rounded-control border px-2.5 py-1 text-micro font-bold ${
                      neighborFilter === f
                        ? 'border-coral bg-white/10 text-white'
                        : 'border-white/12 text-white/60 hover:text-white'
                    }`}
                  >
                    {f === 'all' ? 'All' : `${MEDIUM_NAME[f]}s`}
                  </button>
                ))}
              </div>
            </div>
            {neighbors.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {neighbors.map(n => (
                  <button
                    key={n.mediaId}
                    type="button"
                    onClick={() =>
                      setSelected({
                        id: n.mediaId,
                        name: n.title,
                        media_type: n.kind,
                        external_source: 'catalog',
                        external_rating: null,
                        summary: null
                      })
                    }
                    className="cursor-pointer rounded-control border border-white/10 bg-sunk p-3 text-left transition-colors hover:border-coral/60"
                  >
                    <div className="flex items-center justify-between gap-2 text-micro">
                      <span className="flex items-center gap-1.5 font-bold uppercase text-white/60">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ background: MEDIUM_HEX[n.kind] }}
                        />
                        {MEDIUM_NAME[n.kind]}
                      </span>
                      <span className="font-extrabold text-coral">{n.match}%</span>
                    </div>
                    <p className="mt-1 truncate text-meta font-bold text-white">{n.title}</p>
                    <p className="mt-0.5 truncate text-micro text-white/55">{n.reason}</p>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-meta text-white/50">No close neighbors above threshold yet.</p>
            )}
        </section>
      </div>
    ) : (
      <div className="text-meta text-white/55">Select a title on the left to inspect its ML representation.</div>
    )}
    </div>
  </div>
);
}
