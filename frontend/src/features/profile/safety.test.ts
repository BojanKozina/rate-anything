import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/supabaseClient', () => ({ supabase: {} }));
import { NOTE_MAX, reportProblem } from './safety';
import { checkName } from './data';

describe('reportProblem', () => {
  it('needs a reason the form offers', () => {
    expect(reportProblem('person', null, '')).toBe('Pick a reason.');
    // spoilers are about a review, never a person (reports_spoiler_is_review)
    expect(reportProblem('person', 'spoiler', '')).toBe('Pick a reason.');
    expect(reportProblem('review', 'profile', '')).toBe('Pick a reason.');
    expect(reportProblem('review', 'spoiler', '')).toBe('');
  });
  it('wants words for "something else", and not too many', () => {
    expect(reportProblem('person', 'other', '   ')).toBe('Tell us a bit more.');
    expect(reportProblem('person', 'other', 'fake reviews')).toBe('');
    expect(reportProblem('person', 'spam', 'x'.repeat(NOTE_MAX + 1))).toMatch(/under 300/);
  });
});

describe('checkName', () => {
  it('refuses reserved names, as the database does', () => {
    expect(checkName('admin', '', false).ok).toBe(false);
    expect(checkName('shelf.keeper', '', false).ok).toBe(true);
    expect(checkName('_edge', '', false).ok).toBe(false);
  });
});
