import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabaseClient', () => ({ supabase: {} }));
const { VERSION_RE, ago, reportCounts, stars, topReason } = await import('./api');

describe('dev console helpers', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  it('says how long ago', () => {
    expect(ago('2026-12-15T11:59:30Z', now)).toBe('Just now');
    expect(ago('2026-12-15T11:48:00Z', now)).toBe('12 min ago');
    expect(ago('2026-12-15T09:00:00Z', now)).toBe('3 h ago');
    expect(ago('2026-12-13T12:00:00Z', now)).toBe('2 d ago');
    expect(ago('2026-11-01T12:00:00Z', now)).toBe('1 Nov 2026');
  });
  it('suggests the most reported reason', () => {
    const c = reportCounts(['spoiler', 'spam', 'spoiler', 'profile', 'other']);
    expect(c).toEqual({ spoiler: 2, spam: 1, guidelines: 2 });
    expect(topReason(c)).toBe('spoiler'); // a tie goes to the one listed first
    expect(topReason({})).toBe('guidelines');
  });
  it('draws half stars', () => {
    expect(stars(4.5)).toBe('★★★★½');
    expect(stars(3)).toBe('★★★');
  });
  it('wants three numbers for a version', () => {
    expect(VERSION_RE.test('0.4.2')).toBe(true);
    expect(VERSION_RE.test('0.4')).toBe(false);
    expect(VERSION_RE.test('v0.4.2')).toBe(false);
  });
});
