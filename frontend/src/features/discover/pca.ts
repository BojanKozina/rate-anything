import type { SvdMapNode } from './api';

export type ProjectedPoint = {
  key: string;
  x: number; // normalized [-1, 1]
  y: number; // normalized [-1, 1]
  node?: SvdMapNode;
  isYou?: boolean;
};

/**
 * Compute top 2 Principal Components over the 48-dim SVD vectors returned by
 * Postgres (`discover_svd_map`), projecting user's logged library + picks +
 * weighted "You" taste centroid into one shared 2D plane.
 */
export function projectSvdTo2D(rawNodes: SvdMapNode[]): ProjectedPoint[] {
  const valid = rawNodes.filter(n => Array.isArray(n.svd) && n.svd.length > 0);
  if (!valid.length) return [];

  // Deduplicate nodeIds: keep 'logged'/'seed' role over 'pick' if present twice.
  const dedup = new Map<number, SvdMapNode>();
  for (const n of valid) {
    const prev = dedup.get(n.nodeId);
    if (!prev || (prev.role === 'pick' && n.role !== 'pick')) dedup.set(n.nodeId, n);
  }
  const nodes = [...dedup.values()];
  // Use max vector length across all nodes (zero-padding shorter vectors) so mixing
  // 48D, 64D, and 384D vectors never introduces `undefined` -> `NaN` in dot products.
  const dim = Math.max(...nodes.map(node => node.svd.length));
  if (dim <= 0) return [];
  const n = nodes.length;

  const vecs = nodes.map(node => {
    const out = new Array<number>(dim);
    for (let d = 0; d < dim; d++) {
      const v = node.svd[d];
      out[d] = typeof v === 'number' && Number.isFinite(v) ? v : 0;
    }
    return out;
  });

  // Mean-center
  const mean = new Array<number>(dim).fill(0);
  for (const vec of vecs) {
    for (let d = 0; d < dim; d++) mean[d] += vec[d];
  }
  for (let d = 0; d < dim; d++) mean[d] /= n;

  const centered = vecs.map(vec => vec.map((v, d) => v - mean[d]));

  // Power iteration for eigenvector on symmetric covariance C = X^T X
  const powerVec = (exclude?: number[]) => {
    let v = new Array<number>(dim).fill(0).map((_, i) => ((i % 3) - 1) * 0.1 + 0.13);
    const normalize = (vec: number[]) => {
      let norm = 0;
      for (const x of vec) norm += x * x;
      const l = Math.sqrt(norm) || 1;
      return vec.map(x => x / l);
    };
    v = normalize(v);

    for (let iter = 0; iter < 24; iter++) {
      // w = X^T (X v)
      const next = new Array<number>(dim).fill(0);
      for (const row of centered) {
        let dot = 0;
        for (let d = 0; d < dim; d++) dot += row[d] * v[d];
        for (let d = 0; d < dim; d++) next[d] += row[d] * dot;
      }
      if (exclude) {
        let proj = 0;
        for (let d = 0; d < dim; d++) proj += next[d] * exclude[d];
        for (let d = 0; d < dim; d++) next[d] -= proj * exclude[d];
      }
      v = normalize(next);
    }
    return v;
  };

  const pc1 = powerVec();
  const pc2 = powerVec(pc1);

  // Weighted "You" vector across rated/logged nodes
  const youVec = new Array<number>(dim).fill(0);
  let wSum = 0;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.role === 'pick') continue;
    const weight = Math.max(0.4, (node.rating ?? 4) - 2.5);
    for (let d = 0; d < dim; d++) youVec[d] += centered[i][d] * weight;
    wSum += weight;
  }
  if (wSum > 0) for (let d = 0; d < dim; d++) youVec[d] /= wSum;

  const project = (vec: number[]) => {
    let x = 0;
    let y = 0;
    for (let d = 0; d < dim; d++) {
      x += vec[d] * pc1[d];
      y += vec[d] * pc2[d];
    }
    return { x, y };
  };

  const rawCoords: { key: string; x: number; y: number; node?: SvdMapNode; isYou?: boolean }[] =
    centered.map((row, idx) => {
      const p = project(row);
      return { key: `n:${nodes[idx].nodeId}`, x: p.x, y: p.y, node: nodes[idx] };
    });

  if (wSum > 0) {
    const yp = project(youVec);
    rawCoords.push({ key: 'you', x: yp.x, y: yp.y, isYou: true });
  }

  let maxAbs = 0.001;
  for (const p of rawCoords) {
    if (Number.isFinite(p.x)) maxAbs = Math.max(maxAbs, Math.abs(p.x));
    if (Number.isFinite(p.y)) maxAbs = Math.max(maxAbs, Math.abs(p.y));
  }

  return rawCoords.map(p => ({
    ...p,
    x: Number.isFinite(p.x) ? p.x / maxAbs : 0,
    y: Number.isFinite(p.y) ? p.y / maxAbs : 0
  }));
}
