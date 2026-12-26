import model from './theme-model.json' with { type: 'json' };

type ModelShape = {
  version: number;
  themes: string[];
  axes?: Record<string, 'plot' | 'feel' | 'mechanic'>;
  tag_map: Record<string, [string, number]>;
  idf: Record<string, number>;
  intercepts: number[];
  vocab: Record<string, [number, number]>;
  weights: Record<string, [number, number][]>;
  svd_basis: number[][];
};

const M = model as unknown as ModelShape;

export const CANONICAL_THEMES: readonly string[] = M.themes;
export const CANONICAL_THEME_SET: ReadonlySet<string> = new Set(M.themes);
const CANONICAL_BY_LOWER = new Map(M.themes.map(t => [t.toLowerCase(), t]));

/** Case/whitespace-insensitive lookup; null when the name is not a canonical theme. */
export function canonicalThemeOf(name: string): string | null {
  return CANONICAL_BY_LOWER.get(name.trim().toLowerCase()) ?? null;
}

/** The source tags that mean this theme, strongest first. */
export function tagsOf(theme: string): string[] {
  return Object.entries(M.tag_map)
    .filter(([, [canonical]]) => canonical === theme)
    .sort((a, b) => b[1][1] - a[1][1])
    .map(([tag]) => tag);
}

export function isCanonicalTheme(name: string): boolean {
  return canonicalThemeOf(name) !== null;
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'his', 'her',
  'she', 'him', 'they', 'them', 'their', 'are', 'was', 'were', 'been', 'being',
  'have', 'has', 'had', 'not', 'but', 'you', 'your', 'all', 'can', 'will',
  'just', 'more', 'one', 'two', 'out', 'about', 'who', 'what', 'when', 'where',
  'which', 'while', 'over', 'also', 'only', 'than', 'then', 'its', 'there',
  'here', 'other', 'new', 'game', 'player', 'players', 'book', 'novel', 'story',
  'world', 'life', 'time', 'years', 'year', 'first', 'most', 'way', 'must',
  'through', 'own', 'find', 'set', 'make', 'made', 'take', 'well', 'very',
]);

function normalizeTag(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

function mapRawTags(pairs: [string, number][]): Record<string, number> {
  const buckets: Record<string, number> = {};
  for (const [raw, weight] of pairs) {
    if (!raw || weight <= 0) continue;
    const hit = M.tag_map[normalizeTag(raw)];
    if (!hit) continue;
    const [canonical, mult] = hit;
    const score = Math.min(1, weight * mult);
    const prev = buckets[canonical] ?? 0;
    const [hi, lo] = prev >= score ? [prev, score] : [score, prev];
    buckets[canonical] = Math.min(1, hi + 0.14 * lo);
  }
  return buckets;
}

function tokenize(text: string): string[] {
  const matches = text.toLowerCase().match(/[a-z][a-z0-9]{1,24}/g) ?? [];
  const words = matches.filter(w => !STOPWORDS.has(w));
  const tokens = [...words];
  for (let i = 0; i < words.length - 1; i++) {
    tokens.push(`${words[i]}_${words[i + 1]}`);
  }
  return tokens;
}

function englishStats(text: string): { alphaWords: number; matched: number; ratio: number } {
  const words = text.toLowerCase().match(/[a-z]{2,24}/g) ?? [];
  let matched = 0;
  for (const w of words) {
    if (STOPWORDS.has(w) || M.vocab[w] !== undefined) matched++;
  }
  return {
    alphaWords: words.length,
    matched,
    ratio: words.length ? matched / words.length : 0
  };
}

/** Avoid embedding sparse/non-English title-only entries that match onto generic noise. */
export function hasEmbedSignal(params: {
  feelLine?: string | null;
  genres?: string[];
  themes?: string[];
  semanticHint?: string | null;
  summary?: string | null;
}): boolean {
  if ((params.feelLine ?? '').trim().length >= 8) return true;
  if ((params.genres?.length ?? 0) > 0 || (params.themes?.length ?? 0) > 0) return true;
  const summary = (params.summary ?? '').trim();
  if (summary.length >= 35) {
    const s = englishStats(summary);
    if (s.alphaWords >= 6 && s.matched >= 5 && s.ratio >= 0.28) return true;
  }
  const hint = (params.semanticHint ?? '').trim();
  if (hint.length >= 12) {
    const h = englishStats(hint);
    if (h.matched >= 3 && h.ratio >= 0.35) return true;
  }
  return false;
}

/** Least a text's own words must add to a theme. Quiet dramas reach 0.001, adventures 0.03 and up. */
const WORDS_SAY = 0.02;

function predictTextScores(text: string): number[] {
  const tokens = tokenize(text);
  const tf = new Map<number, number>();
  for (const tok of tokens) {
    const entry = M.vocab[tok];
    if (!entry) continue;
    const idx = entry[0];
    tf.set(idx, (tf.get(idx) ?? 0) + 1);
  }
  if (tf.size < 2) {
    return M.themes.map(() => 0);
  }
  const vec = new Map<number, number>();
  const idfByIdx = new Map<number, number>();
  for (const tok of tokens) {
    const entry = M.vocab[tok];
    if (entry) idfByIdx.set(entry[0], entry[1]);
  }
  let normSq = 0;
  for (const [idx, count] of tf) {
    const w = (1 + Math.log(count)) * (idfByIdx.get(idx) ?? 1);
    vec.set(idx, w);
    normSq += w * w;
  }
  const norm = Math.sqrt(normSq) || 1;
  for (const [idx, w] of vec) vec.set(idx, w / norm);

  return M.themes.map((tname, k) => {
    const base = M.intercepts[k] ?? 0;
    let said = 0;
    for (const [featIdx, weight] of M.weights[tname] ?? []) {
      const xv = vec.get(featIdx);
      if (xv !== undefined) said += xv * weight;
    }
    // The starting score of Action & Adventure (0.65, most training text was games) passes
    // every bar by itself, so any text got it. The words have to point there too.
    return said < WORDS_SAY ? 0 : Math.max(0, Math.min(1, base + said));
  });
}

export type MLInput = {
  title?: string | null;
  summary?: string | null;
  genres?: string[];
  gameModes?: string[];
  perspectives?: string[];
  rawThemes?: string[];
  keywords?: string[];
};

export type MLScore = {
  themes: string[];
  promptThemes: string[];
  themeScores: Record<string, number>;
  svd: number[];
  semanticHint: string;
};

let aiSession:
  | { run: (input: string, opts?: Record<string, unknown>) => Promise<number[] | Float32Array> }
  | null
  | undefined;

/**
 * Compute a 384-dim `thenlper/gte-small` semantic embedding inside Supabase Edge Runtime
 * (free, built-in model with zero external API calls). Safely returns null outside Edge Runtime.
 */
export async function embedText(text: string): Promise<number[] | null> {
  const trimmed = text.trim().slice(0, 1400);
  if (trimmed.length < 4) return null;
  try {
    if (aiSession === undefined) {
      const g = globalThis as {
        Supabase?: { ai?: { Session?: new (model: string) => NonNullable<typeof aiSession> } };
      };
      aiSession = g.Supabase?.ai?.Session ? new g.Supabase.ai.Session('gte-small') : null;
    }
    if (!aiSession) return null;
    const vec = await aiSession.run(trimmed, { mean_pool: true, normalize: true });
    if (Array.isArray(vec) || ArrayBuffer.isView(vec)) {
      return Array.from(vec as Iterable<number>, x => Math.round(Number(x) * 10000) / 10000);
    }
    return null;
  } catch (e) {
    console.warn('[ml] gte-small embed failed:', e);
    return null;
  }
}

export function buildSemanticPrompt(params: {
  mediaType?: string | null;
  title?: string | null;
  feelLine?: string | null;
  genres?: string[];
  semanticHint?: string | null;
  themes?: string[];
  summary?: string | null;
}): string {
  const parts: string[] = [];
  if (params.title) parts.push(`${params.mediaType ? `${params.mediaType}: ` : ''}${params.title}`);
  if (params.feelLine) parts.push(`Feel: ${params.feelLine}`);
  if (params.genres?.length) parts.push(`Genres: ${params.genres.slice(0, 6).join(', ')}`);
  if (params.themes?.length) parts.push(`Themes: ${params.themes.slice(0, 6).join(', ')}`);
  if (params.semanticHint) parts.push(`Cues: ${params.semanticHint}`);
  if (params.summary) parts.push(`Synopsis: ${params.summary.slice(0, 800)}`);
  return parts.join('. ');
}

const SPECIFIC_GAME_GENRES = new Set([
  'Puzzle', 'Simulator', 'Platform', 'Role-playing (RPG)', 'Tactical',
  'Turn-based strategy (TBS)', 'Real Time Strategy (RTS)', 'Music',
  'Racing', 'Shooter', "Hack and slash/Beat 'em up", 'Point-and-click',
  'Card & Board Game', 'Visual Novel'
]);

/**
 * Predict canonical cross-media themes [0..1] + 64-dim TruncatedSVD vector
 * from raw source tags/modes/keywords + TF-IDF Ridge text classifier.
 */
export function scoreMediaML(input: MLInput): MLScore {
  const modes = (input.gameModes ?? []).filter(m => m.toLowerCase() !== 'single player');
  const rawPairs: [string, number][] = [
    ...(input.rawThemes ?? []).map(t => [t, 0.92] as [string, number]),
    ...modes.map(m => [m, 0.90] as [string, number]),
    ...(input.keywords ?? []).map(k => [k, 0.78] as [string, number]),
    ...(input.genres ?? []).map(g => [g, SPECIFIC_GAME_GENRES.has(g) ? 0.62 : 0.48] as [string, number]),
  ];
  const det = mapRawTags(rawPairs);
  const hasDet = Object.keys(det).length > 0;

  const summaryText = (input.summary ?? '').trim();
  const text = [
    input.title ?? '',
    ...(input.genres ?? []),
    ...modes,
    ...(input.keywords ?? []).slice(0, 10),
    summaryText,
  ].join(' ').trim();

  const textStats = englishStats(text);
  const sumStats = englishStats(summaryText);
  const textTrustworthy = hasDet
    ? textStats.alphaWords >= 4 && textStats.matched >= 3
    : summaryText.length >= 35 && sumStats.alphaWords >= 7 && sumStats.matched >= 5 && sumStats.ratio >= 0.30;

  const textPreds = textTrustworthy && text.length > 4
    ? predictTextScores(text)
    : M.themes.map(() => 0);

  const combined: [string, number][] = [];
  for (let k = 0; k < M.themes.length; k++) {
    const tname = M.themes[k];
    const d = det[tname] ?? 0;
    const ml = textPreds[k] ?? 0;
    // Reject weak Ridge guesses when authoritative source tags already exist so false
    // positive text activations don't pollute feel or embedding prompts.
    const val = d > 0
      ? Math.max(d, Math.min(1, 0.78 * d + 0.32 * ml))
      : ml >= (hasDet ? 0.34 : 0.24)
        ? ml
        : 0;
    if (val >= 0.16) combined.push([tname, val]);
  }
  combined.sort((a, b) => b[1] - a[1]);

  if (combined.length === 0 && (hasDet || textTrustworthy)) {
    // Only fall back to confident Ridge predictions when text itself looks trustworthy.
    const ranked = M.themes
      .map((name, k) => [name, textPreds[k] ?? 0] as [string, number])
      .filter(([, v]) => v >= 0.14)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
    combined.push(...ranked);
  }

  const top = combined.slice(0, 14);
  const themeScores: Record<string, number> = {};
  for (const [name, score] of top) {
    themeScores[name] = Math.round(score * 10000) / 10000;
  }

  // Project weighted theme vector through 64-dim SVD basis.
  const dim = M.svd_basis[0]?.length ?? 64;
  const svdRaw = new Array<number>(dim).fill(0);
  for (let k = 0; k < M.themes.length; k++) {
    const w = (themeScores[M.themes[k]] ?? 0) * (M.idf[M.themes[k]] ?? 1);
    if (w <= 0) continue;
    const row = M.svd_basis[k];
    if (!row) continue;
    for (let d = 0; d < dim; d++) svdRaw[d] += w * row[d];
  }
  let svdNormSq = 0;
  for (let d = 0; d < dim; d++) svdNormSq += svdRaw[d] * svdRaw[d];
  const svdNorm = Math.sqrt(svdNormSq) || 1;
  const svd = svdRaw.map(v => Math.round((v / svdNorm) * 10000) / 10000);
  const hintParts: string[] = [];
  for (const tok of [...modes, ...(input.perspectives ?? []).slice(0, 2), ...(input.genres ?? []), ...(input.keywords ?? [])]) {
    if (tok && !hintParts.includes(tok)) hintParts.push(tok);
    if (hintParts.length >= 20) break;
  }
  const semanticHint = hintParts.join(', ');

  return {
    themes: top.filter(([, v]) => v >= 0.25).slice(0, 10).map(([n]) => n),
    promptThemes: top.filter(([, v]) => v >= 0.50).slice(0, 6).map(([n]) => n),
    themeScores,
    svd,
    semanticHint,
  };
}

export type RidgeAttribution = {
  theme: string;
  textScore: number;
  topTokens: { token: string; weight: number }[];
};

/**
 * Explain which words/bigrams in an item's title/genres/summary drove the
 * TF-IDF + L2 Multi-Output Ridge classifier predictions.
 */
export function explainMediaText(input: MLInput): RidgeAttribution[] {
  const text = [
    input.title ?? '',
    ...(input.genres ?? []),
    ...(input.keywords ?? []).slice(0, 10),
    input.summary ?? '',
  ].join(' ').trim();
  if (text.length < 4) return [];

  const tokens = tokenize(text);
  const tf = new Map<number, { token: string; count: number; idf: number }>();
  for (const tok of tokens) {
    const entry = M.vocab[tok];
    if (!entry) continue;
    const prev = tf.get(entry[0]);
    if (prev) prev.count += 1;
    else tf.set(entry[0], { token: tok.replaceAll('_', ' '), count: 1, idf: entry[1] });
  }
  if (tf.size === 0) return [];

  const vec = new Map<number, { token: string; val: number }>();
  let normSq = 0;
  for (const [idx, info] of tf) {
    const w = (1 + Math.log(info.count)) * info.idf;
    vec.set(idx, { token: info.token, val: w });
    normSq += w * w;
  }
  const norm = Math.sqrt(normSq) || 1;
  for (const v of vec.values()) v.val /= norm;

  const out: RidgeAttribution[] = [];
  for (let k = 0; k < M.themes.length; k++) {
    const tname = M.themes[k];
    let s = M.intercepts[k] ?? 0;
    const contribs: { token: string; weight: number }[] = [];
    for (const [featIdx, weight] of M.weights[tname] ?? []) {
      const hit = vec.get(featIdx);
      if (!hit) continue;
      const c = hit.val * weight;
      s += c;
      if (Math.abs(c) >= 0.005) contribs.push({ token: hit.token, weight: Math.round(c * 1000) / 1000 });
    }
    const clamped = Math.max(0, Math.min(1, s));
    if (clamped >= 0.14 || contribs.some(c => c.weight >= 0.03)) {
      contribs.sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
      out.push({
        theme: tname,
        textScore: Math.round(clamped * 1000) / 1000,
        topTokens: contribs.slice(0, 6),
      });
    }
  }
  out.sort((a, b) => b.textScore - a.textScore);
  return out.slice(0, 8);
}
