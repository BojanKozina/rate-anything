let currentPath = '';
let previousPath = '';

/**
 * Tracks the last visited route so back rails work even when navigation didn't
 * pass explicit `state.from`. Ignores `/profile` because it redirects to `/@handle`.
 */
export function recordRoute(pathname: string): void {
  if (!pathname || pathname === currentPath) return;
  if (currentPath && currentPath !== '/profile') {
    previousPath = currentPath;
  }
  currentPath = pathname;
}

export function getPreviousRoute(): string {
  return previousPath;
}

export function routeLabel(pathname: string): string {
  if (!pathname || pathname === '/home') return 'home';
  if (pathname === '/profile' || pathname.startsWith('/@')) return 'profile';
  if (pathname.startsWith('/settings')) return 'settings';
  if (pathname.startsWith('/games/') || pathname.startsWith('/movies/') || pathname.startsWith('/books/')) return 'details';
  return 'previous page';
}
