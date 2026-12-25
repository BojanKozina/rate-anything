import { lazy, Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { useScrollMemory } from '@/components/scrollMemory';
import OfflineBanner from '@/components/errors/OfflineBanner';
import { Maintenance, NoConnection, Suspended, TooMany, UpdateRequired } from '@/components/errors/pages';
import { useSession } from '@/features/auth/useSession';
import { isTextField } from '@/features/library/menuTag';
import { CONTACT } from '@/features/settings/docs';
import { refreshStatus, useAppStatus } from '@/lib/appStatus';
import { clearLimited, useNet } from '@/lib/netStatus';
import { reachable } from '@/lib/supabaseClient';
import { APP_VERSION, isOlder, RELEASE_URL } from '@/lib/version';
import { recordRoute } from '@/lib/lastRoute';
import { useRealtimeSocial } from '@/lib/realtimeSocial';
import TitleBar from './TitleBar';

// lazy, so the sign-in screen doesn't load the add search and the icon pack
const TopBar = lazy(() => import('./TopBar'));

const OPEN = new Set(['terms', 'privacy', 'credits', 'guidelines', 'suspended']);

export default function AppLayout() {
  // Every page that scrolls here keeps its place. The home does not scroll in this
  // box — it fills it and scrolls inside itself — so it remembers its own.
  const path = useLocation().pathname;
  useEffect(() => {
    recordRoute(path);
  }, [path]);
  const scroller = useScrollMemory<HTMLDivElement>(path);
  // the webview's own menu (Reload, Inspect…) has no place in an app, except to copy and paste
  useEffect(() => {
    const on = (e: MouseEvent) => {
      if (!isTextField(e.target as Element)) e.preventDefault();
    };
    window.addEventListener('contextmenu', on);
    return () => window.removeEventListener('contextmenu', on);
  }, []);
  // a file let go anywhere would open in place of the app
  useEffect(() => {
    const on = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    window.addEventListener('dragover', on);
    window.addEventListener('drop', on);
    return () => { window.removeEventListener('dragover', on); window.removeEventListener('drop', on); };
  }, []);
  const net = useNet();
  const navigate = useNavigate();
  const status = useAppStatus();
  const signedIn = useSession();
  useRealtimeSocial(Boolean(signedIn));
  // signing in and the legal pages stay reachable, or a dev could never get past maintenance
  const open = path === '/' || OPEN.has(path.slice(1));
  const logOut = async () => {
    // loaded when needed: it brings the library and the widgets with it
    await (await import('@/features/auth/signOut')).signOut();
    navigate('/', { replace: true });
  };
  // bumped by 429's Try again: remounting the page re-runs its requests
  const [round, setRound] = useState(0);

  // the home switches the bar off while its widgets are being moved

  const outdated = Boolean(status?.min_version && isOlder(APP_VERSION, status.min_version));

  // opened with no internet: there is no page behind the banner to read
  const nothing = net.offline && !net.reached && Boolean(signedIn) && !open;

  const blocked = net.down ? (
    <Maintenance until={net.down.until} onCheck={reachable} />
  ) : path === '/suspended' ? (
    <Suspended info={null} contact={CONTACT} onLogout={() => navigate('/', { replace: true })} />
  ) : status?.suspended && signedIn ? (
    <Suspended info={status.suspended} contact={CONTACT} onLogout={() => void logOut()} />
  ) : outdated && !status?.dev && signedIn && !open ? (
    <UpdateRequired current={APP_VERSION} minVersion={status!.min_version} releaseUrl={RELEASE_URL} />
  ) : status?.maintenance && !status.dev && signedIn && !open ? (
    <Maintenance until={null} message={status.message} onCheck={async () => !(await refreshStatus())?.maintenance} />
  ) : nothing ? (
    <NoConnection />
  ) : net.limited != null && !open ? (
    <TooMany seconds={net.limited} onRetry={() => { clearLimited(); setRound(r => r + 1); }} />
  ) : null;
  // a screen that takes over the whole app has nowhere for the bar to lead
  const bar = signedIn && !open && (!blocked || net.limited != null) && !net.down;

  return (
    <div className="relative flex h-screen flex-col">
      <TitleBar />
      {bar && (
        <Suspense fallback={<div className="h-(--bar-h) shrink-0 border-b border-white/9" />}>
          <TopBar />
        </Suspense>
      )}

      <main className="group/main relative flex-1 overflow-hidden">
        <OfflineBanner />
        <div
          ref={scroller}
          // dimmed, not blocked: what's on screen can still be read while offline
          className="h-full has-[[data-k=offline]]:opacity-100! overflow-y-auto overscroll-contain transition-opacity [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin"
          style={{ opacity: net.offline ? 0.7 : 1 }}
        >
          {blocked ?? <Outlet key={round} />}
        </div>
      </main>
    </div>
  );
}
