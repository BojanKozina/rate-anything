import pkg from '../../package.json';

export const APP_VERSION = pkg.version;
export const RELEASE_URL = 'https://github.com/BojanKozina/rate-anything/releases/latest';
export const LAST_VERSION_KEY = 'ra:last-version';

/** Patch notes shown in the green release banner the first time a user launches a new version. */
export const PATCH_NOTES: Record<string, string> = {
  '0.1.0': 'Initial desktop release.',
  '0.2.0': 'Live Realtime updates, redesigned notifications, and cleaner widgets.',
  '0.2.1': 'Notification and profile fixes, refreshed presets, and smoother home loading.',
  '0.5.0': 'Add-ons are here: rate cars, D&D monsters, Yu-Gi-Oh! cards, board games, or make your own. Find them under More. Also new: likes on reviews, and Coming up.',
  '0.5.1': 'Minor fixes.',
  '0.5.2': 'Discover page improvement.',
  '0.5.3': 'Minor fixes.'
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
    const text = PATCH_NOTES[current] ?? 'Bug fixes and improvements.';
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

type SaucerBridge = {
  call?: <T = unknown>(name: string, params?: unknown[]) => Promise<T>;
};

export type UpdateResult =
  | { kind: 'available'; version: string }
  | { kind: 'browser' }
  | { kind: 'up_to_date' }
  | { kind: 'restarting' }
  | { kind: 'error'; message: string };

/** Only asks whether there is a newer version; nothing is downloaded. */
export const checkForUpdate = (releaseUrl = RELEASE_URL) => askUpdater('check_for_update', releaseUrl);

/**
 * Shared Velopack updater bridge used by both Settings -> About and the mandatory
 * UpdateRequired screen; falls back to opening `releaseUrl` in browser builds.
 */
export const checkAndInstallUpdate = (releaseUrl = RELEASE_URL) => askUpdater('check_and_install_update', releaseUrl);

async function askUpdater(name: string, releaseUrl: string): Promise<UpdateResult> {
  const saucer = (window as Window & { saucer?: SaucerBridge }).saucer;
  if (!saucer?.call) {
    window.open(releaseUrl, '_blank', 'noopener,noreferrer');
    return { kind: 'browser' };
  }
  try {
    const res = await saucer.call<string>(name, []);
    if (res === 'up_to_date') return { kind: 'up_to_date' };
    if (res?.startsWith('available:')) return { kind: 'available', version: res.slice(10) };
    if (res === 'restarting') return { kind: 'restarting' };
    if (res?.startsWith('error:')) {
      return { kind: 'error', message: res.slice(6) || 'Could not check for updates.' };
    }
    return { kind: 'up_to_date' };
  } catch (e) {
    return { kind: 'error', message: e instanceof Error ? e.message : 'Could not check for updates.' };
  }
}
