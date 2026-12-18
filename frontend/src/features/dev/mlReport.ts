import { fetchConstellation, fetchTasteDna } from '@/features/discover/api';
import type { ConstellationPick, DiscoverFilter, TasteDnaItem } from '@/features/discover/api';
import { errText } from '@/features/library/labels';
import type { MediaType } from '@/features/library/labels';
import { download } from '@/features/settings/api';
import { supabase } from '@/lib/supabaseClient';

export type MlReportEmbed = { total: number; embedded: number; with_hint: number; with_feel?: number } | null;

export type MlReportShelfItem = {
  mediaId: number;
  name: string;
  kind: string;
  status: string;
  rating: number | null;
  favourited: boolean;
  source: string;
  ratingCount: number | null;
};

export type MlReportDismissedItem = {
  mediaId: number;
  name: string;
  kind: string;
  seedId: number | null;
  feedbackKind: string;
};

export type MlReportNeighbor = {
  mediaId: number;
  title: string;
  kind: MediaType;
  match: number;
  reason: string;
};

export type MlReportInspected = {
  id: number;
  name: string;
  kind: MediaType;
  source: string;
  rating: number | null;
  themes: { name: string; accuracy: number; idf: number }[];
  ridge: { theme: string; textScore: number; topTokens: { token: string; weight: number }[] }[];
  neighbors: Partial<Record<'all' | MediaType, MlReportNeighbor[]>>;
};

export type MlDebugSnapshot = {
  generatedAt: string;
  userHandle?: string | null;
  embedStatus: MlReportEmbed;
  tasteDna: TasteDnaItem[];
  shelf: MlReportShelfItem[];
  dismissed: MlReportDismissedItem[];
  constellation: Partial<Record<DiscoverFilter, ConstellationPick[]>>;
  constellationErrors: Partial<Record<DiscoverFilter, string>>;
  inspected: MlReportInspected | null;
};

const FILTERS: DiscoverFilter[] = ['all', 'game', 'movie', 'book'];

function pickOne<T>(v: T | T[] | null | undefined): T | null {
  if (!v) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

function formatThemePairs(pick: ConstellationPick): string {
  const keys = new Set([...Object.keys(pick.seedThemes), ...Object.keys(pick.pickThemes)]);
  return [...keys]
    .map(name => ({
      name,
      seed: Math.round((pick.seedThemes[name] ?? 0) * 100),
      pick: Math.round((pick.pickThemes[name] ?? 0) * 100)
    }))
    .sort((a, b) => Math.min(b.seed, b.pick) + (b.seed + b.pick) * 0.25 - (Math.min(a.seed, a.pick) + (a.seed + a.pick) * 0.25))
    .slice(0, 6)
    .map(x => `${x.name} ${x.seed}/${x.pick}`)
    .join(', ');
}

/** Format a compact, paste-ready Markdown snapshot of Discover & ML Inspector state. */
export function formatMlDebugReport(snap: MlDebugSnapshot): string {
  const who = snap.userHandle ? `@${snap.userHandle} · ` : '';
  const lines: string[] = [`# RateAnything ML Debug Snapshot (${who}${snap.generatedAt})`, ''];

  if (snap.embedStatus) {
    const feelPart =
      snap.embedStatus.with_feel != null ? `, ${snap.embedStatus.with_feel} with feel lines` : '';
    lines.push(
      `## Catalog & Embeddings`,
      `- Embedded: **${snap.embedStatus.embedded} / ${snap.embedStatus.total}** (${snap.embedStatus.with_hint} with semantic hints${feelPart})`,
      ''
    );
  }

  if (snap.tasteDna.length) {
    lines.push('## Taste DNA');
    for (const d of snap.tasteDna) {
      lines.push(`- ${d.theme}: ${d.liking.toFixed(2)}★ (${d.items} items · ${d.kinds.join(', ')})`);
    }
    lines.push('');
  }

  lines.push(`## User Shelf (${snap.shelf.length} items)`);
  if (!snap.shelf.length) {
    lines.push('- (none)');
  } else {
    for (const s of snap.shelf) {
      const stars = s.rating != null ? `${s.rating}★` : 'unrated';
      const fav = s.favourited ? ' ♥' : '';
      const cnt = s.ratingCount != null ? `, cnt=${s.ratingCount}` : '';
      lines.push(`- [${s.kind}] ${s.name} (${s.status}, ${stars}${fav} · ${s.source}#${s.mediaId}${cnt})`);
    }
  }
  lines.push('');

  if (snap.dismissed.length) {
    lines.push(`## Dismissed / Not for me (${snap.dismissed.length})`);
    for (const d of snap.dismissed) {
      lines.push(`- [${d.kind}] ${d.name} (#${d.mediaId}, kind=${d.feedbackKind}, seed=#${d.seedId ?? 'none'})`);
    }
    lines.push('');
  }

  lines.push('## Discover Constellation');
  for (const f of FILTERS) {
    lines.push(`### Filter: ${f}`);
    const err = snap.constellationErrors[f];
    if (err) {
      lines.push(`- Error: ${err}`);
      continue;
    }
    const rows = snap.constellation[f] ?? [];
    if (!rows.length) {
      lines.push('- (empty)');
      continue;
    }
    for (const p of rows) {
      const ext = p.pickRating != null ? ` · ext ${Math.round(p.pickRating)}` : '';
      const breakdown = `384D ${Math.round(p.neuralScore * 100)}% | Theme ${Math.round(p.themeScore * 100)}% | 64D ${Math.round(p.svdScore * 100)}% | Taste ${Math.round(p.tasteScore * 100)}%`;
      lines.push(
        `- **${p.seedTitle}** (${p.seedRating.toFixed(1)}★) -> **${p.pickTitle}** [${p.pickType}${p.pickYear ? ` ${p.pickYear}` : ''}${ext}] **${p.match}%** | ${breakdown} | Shared: ${p.sharedThemes.join(', ') || 'none'} | Themes: ${formatThemePairs(p)}`
      );
    }
  }
  lines.push('');

  if (snap.inspected) {
    const it = snap.inspected;
    lines.push(`## Inspected Item: ${it.name} [${it.kind} · ${it.source}#${it.id}]`);
    if (it.themes.length) {
      lines.push(
        '- Stored 72-Themes: ' +
          it.themes.map(t => `${t.name} ${Math.round(t.accuracy * 100)}% (idf ${t.idf.toFixed(2)})`).join(', ')
      );
    }
    if (it.ridge.length) {
      lines.push('- TF-IDF Ridge:');
      for (const r of it.ridge) {
        const toks = r.topTokens.map(t => `${t.token} (${t.weight >= 0 ? '+' : ''}${t.weight.toFixed(2)})`).join(', ');
        lines.push(`  - ${r.theme} (${Math.round(r.textScore * 100)}%): ${toks}`);
      }
    }
    for (const f of FILTERS) {
      const nbs = it.neighbors[f];
      if (!nbs?.length) continue;
      lines.push(
        `- Nearest (${f}): ` + nbs.map(n => `${n.title} [${n.kind}] ${n.match}% (${n.reason})`).join(' | ')
      );
    }
  }

  return lines.join('\n').trim() + '\n';
}

/** Query current user's ML, shelf, constellation, and inspected item state for debugging. */
export async function collectMlDebugReport(opts: {
  includeEmbedStatus?: boolean;
  embedStatus?: MlReportEmbed;
  selected?: { id: number; name: string; media_type: MediaType; external_source: string; external_rating: number | null } | null;
  themes?: { name: string; accuracy: number; idf: number }[];
  ridge?: { theme: string; textScore: number; topTokens: { token: string; weight: number }[] }[];
} = {}): Promise<string> {
  const { data: authData } = await supabase.auth.getUser();
  const uid = authData.user?.id ?? '';

  const [embedRes, profileRes, dnaRes, shelfRes, dismissRes] = await Promise.all([
    opts.includeEmbedStatus
      ? supabase.rpc('dev_embedding_status')
      : Promise.resolve({ data: null, error: null }),
    uid
      ? supabase.from('profiles').select('username').eq('id', uid).maybeSingle()
      : Promise.resolve({ data: null as { username?: string } | null }),
    fetchTasteDna(10).catch(() => [] as TasteDnaItem[]),
    uid
      ? supabase
          .from('user_media')
          .select('media_id, status, rating, favourited, last_event_at, media(name, media_type, external_source, external_rating_count)')
          .eq('user_id', uid)
          .order('last_event_at', { ascending: false })
      : Promise.resolve({ data: [] as unknown[] }),
    uid
      ? supabase
          .from('recommendation_feedback')
          .select('media_id, seed_id, kind, media:media_id(name, media_type)')
          .eq('user_id', uid)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [] as unknown[] })
  ]);

  // Run Discover RPCs sequentially so exporting never triggers concurrent Postgres statement timeouts.
  const constellationResults: {
    filter: DiscoverFilter;
    rows: ConstellationPick[];
    error: string | null;
  }[] = [];
  for (const f of FILTERS) {
    try {
      const rows = await fetchConstellation(f, 6, 2);
      constellationResults.push({ filter: f, rows, error: null });
    } catch (err) {
      const rawMsg = typeof err === 'object' && err !== null && 'message' in err ? String((err as { message?: unknown }).message) : '';
      const msg = rawMsg || errText(err, 'RPC failed');
      constellationResults.push({ filter: f, rows: [], error: msg });
    }
  }

  const neighborResults: { filter: DiscoverFilter; rows: MlReportNeighbor[] }[] = [];
  if (opts.selected) {
    for (const f of FILTERS) {
      const { data } = await supabase.rpc('recommendations_for', {
        seed_id: opts.selected.id,
        media: f,
        want: 6
      });
      neighborResults.push({
        filter: f,
        rows: ((data ?? []) as Record<string, unknown>[]).map(r => ({
          mediaId: Number(r.media_id),
          title: String(r.title ?? ''),
          kind: r.kind as MediaType,
          match: Number(r.match ?? 0),
          reason: String(r.reason ?? '')
        }))
      });
    }
  }

  const shelf: MlReportShelfItem[] = ((shelfRes.data ?? []) as Record<string, unknown>[]).map(r => {
    const m = pickOne(r.media as Record<string, unknown> | Record<string, unknown>[] | null);
    return {
      mediaId: Number(r.media_id),
      name: String(m?.name ?? `#${r.media_id}`),
      kind: String(m?.media_type ?? '?'),
      status: String(r.status ?? ''),
      rating: r.rating == null ? null : Number(r.rating),
      favourited: Boolean(r.favourited),
      source: String(m?.external_source ?? ''),
      ratingCount: m?.external_rating_count == null ? null : Number(m.external_rating_count)
    };
  });

  const dismissed: MlReportDismissedItem[] = ((dismissRes.data ?? []) as Record<string, unknown>[]).map(r => {
    const m = pickOne(r.media as Record<string, unknown> | Record<string, unknown>[] | null);
    return {
      mediaId: Number(r.media_id),
      name: String(m?.name ?? `#${r.media_id}`),
      kind: String(m?.media_type ?? '?'),
      seedId: r.seed_id == null ? null : Number(r.seed_id),
      feedbackKind: String(r.kind ?? 'dismiss')
    };
  });

  const constellation: Partial<Record<DiscoverFilter, ConstellationPick[]>> = {};
  const constellationErrors: Partial<Record<DiscoverFilter, string>> = {};
  for (const res of constellationResults) {
    if (res.error) constellationErrors[res.filter] = res.error;
    else constellation[res.filter] = res.rows;
  }

  let inspected: MlReportInspected | null = null;
  if (opts.selected) {
    const neighbors: Partial<Record<DiscoverFilter, MlReportNeighbor[]>> = {};
    for (const res of neighborResults) neighbors[res.filter] = res.rows;
    inspected = {
      id: opts.selected.id,
      name: opts.selected.name,
      kind: opts.selected.media_type,
      source: opts.selected.external_source,
      rating: opts.selected.external_rating,
      themes: opts.themes ?? [],
      ridge: opts.ridge ?? [],
      neighbors
    };
  }

  return formatMlDebugReport({
    generatedAt: new Date().toISOString(),
    userHandle: profileRes.data?.username ?? null,
    embedStatus: (!embedRes.error && embedRes.data ? (embedRes.data as MlReportEmbed) : (opts.embedStatus ?? null)),
    tasteDna: dnaRes,
    shelf,
    dismissed,
    constellation,
    constellationErrors,
    inspected
  });
}

/** Collect the ML report and either copy it to clipboard (with .md fallback) or download `.md`. */
export async function exportMlDebugReport(
  mode: 'copy' | 'save',
  opts: Parameters<typeof collectMlDebugReport>[0] = {}
): Promise<'Copied report' | 'Saved .md'> {
  const md = await collectMlDebugReport(opts);
  if (mode === 'copy') {
    try {
      await navigator.clipboard.writeText(md);
      return 'Copied report';
    } catch {
      download('rateanything-ml-report.md', md, 'text/markdown;charset=utf-8');
      return 'Saved .md';
    }
  }
  download('rateanything-ml-report.md', md, 'text/markdown;charset=utf-8');
  return 'Saved .md';
}
