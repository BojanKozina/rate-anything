// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { APP_VERSION, isOlder, LAST_VERSION_KEY, markReleaseSeen, readUnseenRelease } from './version';

describe('version', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('matches 0.1.0 from package.json', () => {
    expect(APP_VERSION).toBe('0.1.0');
  });

  it('compares semver versions accurately', () => {
    expect(isOlder('0.1.0', '0.1.0')).toBe(false);
    expect(isOlder('0.1.0', '0.1.1')).toBe(true);
    expect(isOlder('0.1.0', '0.2.0')).toBe(true);
    expect(isOlder('0.1.0', '1.0.0')).toBe(true);
    expect(isOlder('0.2.0', '0.1.9')).toBe(false);
    expect(isOlder('1.0.0', '0.9.9')).toBe(false);
    expect(isOlder('v0.1.0', 'v0.1.1')).toBe(true);
    expect(isOlder('0.1.0', '')).toBe(false);
  });

  it('records first-ever launch silently and surfaces patch notes after an update', () => {
    expect(readUnseenRelease('0.1.0')).toBeNull();
    expect(localStorage.getItem(LAST_VERSION_KEY)).toBe('0.1.0');

    const unseen = readUnseenRelease('0.1.1');
    expect(unseen).toEqual({ version: '0.1.1', text: 'Updated to 0.1.1.' });

    markReleaseSeen('0.1.1');
    expect(localStorage.getItem(LAST_VERSION_KEY)).toBe('0.1.1');
    expect(readUnseenRelease('0.1.1')).toBeNull();
  });
});
