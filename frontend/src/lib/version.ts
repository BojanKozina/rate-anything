import pkg from '../../package.json';

export const APP_VERSION = pkg.version;
export const RELEASE_URL = 'https://github.com/BojanKozina/rate-anything/releases/latest';
export const LAST_VERSION_KEY = 'ra:last-version';

/** Patch notes shown in the green release banner the first time a user launches a new version. */
export const PATCH_NOTES: Record<string, string> = {
  '0.1.0': 'Welcome to RateAnything 0.1.0 — initial desktop release.'
};

function parseSemver(version: string): [number, number, number] {
  const clean = version.trim().replace(/^v/i, '').split('-')[0] ?? '';
  const [maj = '0', min = '0', pat = '0'] = clean.split('.');
  const n = (s: string) => {
    const v = Number.parseInt(s, 10);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  };
  return [n(maj), n(min), n(pat)];
}

/** Returns true when `current` is strictly older than `target` (e.g. "0.1.0" < "0.2.0"). */
export function isOlder(current: string, target: string): boolean {
  if (!target.trim()) return false;
  const a = parseSemver(current);
  const b = parseSemver(target);
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  return false;
}

/**
 * Returns the patch-notes text to show after an update, or `null` when the user
 * is already on the same version (or launching for the very first time).
 */
export function readUnseenRelease(current = APP_VERSION): { version: string; text: string } | null {
  try {
    const prev = localStorage.getItem(LAST_VERSION_KEY);
    if (!prev) {
      localStorage.setItem(LAST_VERSION_KEY, current);
      return null;
    }
    if (prev === current) return null;
    const text = PATCH_NOTES[current] ?? `Updated to ${current}.`;
    return { version: current, text };
  } catch {
    return null;
  }
}

export function markReleaseSeen(current = APP_VERSION): void {
  try {
    localStorage.setItem(LAST_VERSION_KEY, current);
  } catch {
    // ignore storage errors
  }
}
