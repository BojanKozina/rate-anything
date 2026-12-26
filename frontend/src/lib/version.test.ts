// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import pkg from '../../package.json';
import { APP_VERSION, checkAndInstallUpdate, checkForUpdate, isOlder, LAST_VERSION_KEY, markReleaseSeen, PATCH_NOTES, readUnseenRelease } from './version';

describe('version', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('matches the version in package.json', () => {
    expect(APP_VERSION).toBe(pkg.version);
  });

  it('compares semver versions accurately', () => {
    expect(isOlder('0.1.0', '0.1.0')).toBe(false);
    expect(isOlder('0.1.0', '0.1.1')).toBe(true);
    expect(isOlder('0.1.0', '0.2.0')).toBe(true);
    expect(isOlder('0.9.0', '0.10.0')).toBe(true);
    expect(isOlder('0.10.0', '0.9.0')).toBe(false);
    expect(isOlder('0.1.0', '1.0.0')).toBe(true);
    expect(isOlder('0.2.0', '0.1.9')).toBe(false);
    expect(isOlder('1.0.0', '0.9.9')).toBe(false);
    expect(isOlder('v0.1.0', 'v0.1.1')).toBe(true);
    expect(isOlder('0.1.0', '')).toBe(false);
  });

  it('delegates updates via saucer bridge or falls back to opening releases', async () => {
    const win = window as unknown as { saucer?: { call?: (n: string) => Promise<string> } };
    const open = window.open;
    let opened = '';
    window.open = (url => { opened = String(url ?? ''); return null; }) as typeof window.open;
    delete win.saucer;
    expect(await checkAndInstallUpdate('https://example.test/releases')).toEqual({ kind: 'browser' });
    expect(opened).toBe('https://example.test/releases');

    win.saucer = { call: async () => 'up_to_date' };
    expect(await checkAndInstallUpdate()).toEqual({ kind: 'up_to_date' });

    win.saucer = { call: async () => 'error:Network timeout' };
    expect(await checkAndInstallUpdate()).toEqual({ kind: 'error', message: 'Network timeout' });

    // asking must never install
    const called: string[] = [];
    win.saucer = { call: async n => { called.push(n); return 'available:0.6.0'; } };
    expect(await checkForUpdate()).toEqual({ kind: 'available', version: '0.6.0' });
    expect(called).toEqual(['check_for_update']);

    delete win.saucer;
    window.open = open;
  });

  it('records first-ever launch silently and surfaces patch notes after an update', () => {
    expect(readUnseenRelease('0.1.0')).toBeNull();
    expect(localStorage.getItem(LAST_VERSION_KEY)).toBe('0.1.0');

    const unseen = readUnseenRelease('0.1.1');
    expect(unseen).toEqual({ version: '0.1.1', text: 'Bug fixes and improvements.' });
    expect(PATCH_NOTES[APP_VERSION]).toBeTruthy();

    markReleaseSeen('0.1.1');
    expect(localStorage.getItem(LAST_VERSION_KEY)).toBe('0.1.1');
    expect(readUnseenRelease('0.1.1')).toBeNull();
  });
});
