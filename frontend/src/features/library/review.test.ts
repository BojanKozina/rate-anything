import { describe, expect, it } from 'vitest';
import { BODY_MAX, TITLE_MAX, over, overflowNote } from './review';

describe('over', () => {
  it('is zero right up to the limit, including on it', () => {
    expect(over('', TITLE_MAX)).toBe(0);
    expect(over('a'.repeat(99), TITLE_MAX)).toBe(0);
    expect(over('a'.repeat(100), TITLE_MAX)).toBe(0);
  });

  it('counts the overshoot, not the length', () => {
    expect(over('a'.repeat(101), TITLE_MAX)).toBe(1);
    expect(over('a'.repeat(128_612), TITLE_MAX)).toBe(128_512);
  });

  it('charges one per emoji, the way a reader counts them', () => {
    // '🙂'.length is 2 and '🇸🇮'.length is 4: String.length counts UTF-16 units, so a
    // title of fifty emoji would read as over a hundred characters to nobody but
    // JavaScript. Postgres counts code points too, so this agrees with the column.
    expect(over('🙂'.repeat(100), TITLE_MAX)).toBe(0);
    expect(over('🙂'.repeat(101), TITLE_MAX)).toBe(1);
    expect(over('🇸🇮'.repeat(100), TITLE_MAX)).toBe(100); // a flag is two code points
  });

  it('holds for the body limit as well', () => {
    expect(over('x'.repeat(BODY_MAX), BODY_MAX)).toBe(0);
    expect(over('x'.repeat(BODY_MAX + 250), BODY_MAX)).toBe(250);
  });
});

describe('overflowNote', () => {
  it('says nothing while the text fits', () => {
    expect(overflowNote('a'.repeat(100), TITLE_MAX, 'title')).toBe('');
  });

  it('names the field and the overshoot', () => {
    expect(overflowNote('a'.repeat(104), TITLE_MAX, 'title')).toBe(
      'That title is 4 characters too long. Trim it to post.'
    );
  });

  it('does not say "1 characters"', () => {
    expect(overflowNote('a'.repeat(101), TITLE_MAX, 'title')).toContain('1 character too long');
  });

  it('groups the digits, because 128512 is unreadable', () => {
    expect(overflowNote('a'.repeat(128_612), TITLE_MAX, 'title')).toMatch(/128[,. ]512/);
  });
});
