import { describe, expect, it } from 'vitest';
import { projectSvdTo2D } from './pca';
import type { SvdMapNode } from './api';

describe('projectSvdTo2D', () => {
  it('projects multi-dim SVD vectors into [-1, 1] and includes weighted YOU centroid', () => {
    const nodes: SvdMapNode[] = [
      {
        nodeId: 1,
        title: 'Dishonored 2',
        kind: 'game',
        role: 'seed',
        cover: null,
        rating: 5,
        matchScore: null,
        seedId: null,
        svd: [0.9, 0.1, 0.0, 0.0]
      },
      {
        nodeId: 2,
        title: 'Red Rising',
        kind: 'book',
        role: 'seed',
        cover: null,
        rating: 5,
        matchScore: null,
        seedId: null,
        svd: [-0.8, 0.6, 0.0, 0.0]
      },
      {
        nodeId: 3,
        title: 'Deathloop',
        kind: 'game',
        role: 'pick',
        cover: null,
        rating: null,
        matchScore: 78,
        seedId: 1,
        svd: [0.85, 0.15, 0.0, 0.0]
      }
    ];

    const out = projectSvdTo2D(nodes);
    expect(out.length).toBe(4); // 3 items + YOU centroid
    const you = out.find(p => p.isYou);
    expect(you).toBeDefined();
    for (const pt of out) {
      expect(Math.abs(pt.x)).toBeLessThanOrEqual(1.0001);
      expect(Math.abs(pt.y)).toBeLessThanOrEqual(1.0001);
    }
    // Deathloop should land much closer to Dishonored 2 than Red Rising
    const d2 = out.find(p => p.node?.nodeId === 1)!;
    const dl = out.find(p => p.node?.nodeId === 3)!;
    const rr = out.find(p => p.node?.nodeId === 2)!;
    const distDl = Math.hypot(dl.x - d2.x, dl.y - d2.y);
    const distRr = Math.hypot(dl.x - rr.x, dl.y - rr.y);
    expect(distDl).toBeLessThan(distRr);
  });

  it('returns empty array when no SVD vectors are present', () => {
    expect(projectSvdTo2D([])).toEqual([]);
  });

  it('handles mixed vector dimensions (48D vs 64D) without producing NaN', () => {
    const out = projectSvdTo2D([
      {
        nodeId: 1,
        title: 'Custom Game (48D)',
        kind: 'game',
        role: 'seed',
        cover: null,
        rating: 5,
        matchScore: null,
        seedId: null,
        svd: Array.from({ length: 48 }, (_, i) => (i === 0 ? 0.8 : 0.01))
      },
      {
        nodeId: 2,
        title: 'Starter Book (64D)',
        kind: 'book',
        role: 'pick',
        cover: null,
        rating: null,
        matchScore: 80,
        seedId: 1,
        svd: Array.from({ length: 64 }, (_, i) => (i === 1 || i === 55 ? 0.6 : 0))
      }
    ]);
    expect(out.length).toBe(3);
    for (const pt of out) {
      expect(Number.isFinite(pt.x)).toBe(true);
      expect(Number.isFinite(pt.y)).toBe(true);
    }
  });
});
