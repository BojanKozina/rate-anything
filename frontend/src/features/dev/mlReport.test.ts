import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabaseClient', () => ({ supabase: {} }));
const { formatMlDebugReport } = await import('./mlReport');

describe('formatMlDebugReport', () => {
  it('renders shelf, constellation filters, theme comparisons, and inspected item clearly', () => {
    const md = formatMlDebugReport({
      generatedAt: '2026-12-18T19:30:00Z',
      userHandle: 'test2',
      embedStatus: { total: 9000, embedded: 9000, with_hint: 8900 },
      tasteDna: [{ theme: 'Stealth', liking: 5, items: 2, kinds: ['game'] }],
      shelf: [
        {
          mediaId: 10,
          name: 'Dishonored 2',
          kind: 'game',
          status: 'finished',
          rating: 5,
          favourited: true,
          source: 'igdb',
          ratingCount: 1500
        }
      ],
      dismissed: [
        { mediaId: 99, name: 'Face/Off', kind: 'movie', seedId: 10, feedbackKind: 'dismiss' }
      ],
      constellation: {
        all: [
          {
            seedId: 10,
            seedTitle: 'Dishonored 2',
            seedType: 'game',
            seedCover: null,
            seedRating: 5,
            pickId: 20,
            pickTitle: 'Hitman 2: Silent Assassin',
            pickType: 'game',
            pickCover: null,
            pickYear: '2002',
            pickRating: 85,
            match: 66,
            reason: 'Shares Stealth and Action & Adventure',
            sharedThemes: ['Stealth', 'Action & Adventure'],
            themeScore: 0.72,
            tasteScore: 0.41,
            svdScore: 0.61,
            neuralScore: 0.85,
            seedThemes: { Stealth: 0.98, 'Action & Adventure': 0.99 },
            pickThemes: { Stealth: 0.98, 'Action & Adventure': 0.94 }
          }
        ]
      },
      constellationErrors: {},
      inspected: {
        id: 10,
        name: 'Dishonored 2',
        kind: 'game',
        source: 'igdb',
        rating: 5,
        themes: [{ name: 'Stealth', accuracy: 0.98, idf: 0.82 }],
        ridge: [{ theme: 'Stealth', textScore: 0.81, topTokens: [{ token: 'assassin', weight: 0.12 }] }],
        neighbors: {
          all: [{ mediaId: 20, title: 'Hitman 2: Silent Assassin', kind: 'game', match: 66, reason: 'Stealth' }]
        }
      }
    });

    expect(md).toContain('@test2');
    expect(md).toContain('9000 / 9000');
    expect(md).toContain('Dishonored 2');
    expect(md).toContain('Hitman 2: Silent Assassin');
    expect(md).toContain('384D 85%');
    expect(md).toContain('Stealth 98/98');
    expect(md).toContain('Face/Off');
    expect(md).toContain('assassin (+0.12)');
  });
});
