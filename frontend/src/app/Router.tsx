import { Suspense, lazy } from 'react';
import { Navigate, createHashRouter } from 'react-router';
import { Crashed } from '@/components/errors/pages';
import AppLayout from './layout/AppLayout';
import TitleBar from './layout/TitleBar';
import AuthPage from '@/features/auth/AuthPage';
import RequireAuth from '@/features/auth/RequireAuth';

// Everything behind the login pulls in the WebGL backgrounds, the dock and the icon
// pack. Splitting them keeps the auth screen — the only thing a cold start renders —
// off that payload.
const HomePage = lazy(() => import('@/features/home/HomePage'));
const DiscoverPage = lazy(() => import('@/features/discover/DiscoverPage'));
const MediaDetailsPage = lazy(() => import('@/features/media/MediaDetailsPage'));
const ProfilePage = lazy(() => import('@/features/profile/ProfilePage'));
const LoosePage = lazy(() => import('@/features/library/LoosePage'));
const SharedPage = lazy(() => import('@/features/addons/SharedPage'));
const SoonPage = lazy(() => import('@/features/soon/SoonPage'));
const LeftPage = lazy(() => import('@/features/left/LeftPage'));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage'));
const AddonsPage = lazy(() => import('@/features/addons/AddonsPage'));
const AddonPage = lazy(() => import('@/features/addons/AddonPage'));
const AddonTitlePage = lazy(() => import('@/features/addons/TitlePage'));
const AddonAbout = lazy(() => import('@/features/addons/AboutPage'));
const DevPage = lazy(() => import('@/features/dev/DevPage'));
const LegalPage = lazy(() => import('@/features/settings/LegalDoc').then(m => ({ default: m.LegalPage })));
const NotFound = lazy(() => import('@/components/errors/pages').then(m => ({ default: m.NotFound })));

/** Matches the app ground, so a chunk fetch never flashes a lighter panel. */
const guarded = (page: React.ReactNode) => (
  <RequireAuth>
    <Suspense fallback={<div className="h-full w-full bg-ground" />}>{page}</Suspense>
  </RequireAuth>
);

export const router = createHashRouter([
  {
    path: '/',
    element: <AppLayout />,
    errorElement: <div className="flex h-screen flex-col"><TitleBar /><main className="min-h-0 flex-1 overflow-y-auto"><Crashed /></main></div>,
    children: [
      // no path: only so that a page that crashes leaves the title bar and the top bar standing
      {
        errorElement: <Crashed />,
        children: [
          { index: true, element: <AuthPage /> },
          { path: 'games/:id', element: guarded(<MediaDetailsPage type="game" />) },
          { path: 'movies/:id', element: guarded(<MediaDetailsPage type="movie" />) },
          { path: 'books/:id', element: guarded(<MediaDetailsPage type="book" />) },
          { path: 'home', element: guarded(<HomePage />) },
          { path: 'discover', element: guarded(<DiscoverPage />) },
          { path: 'discover/tv', element: <Navigate to="/discover?view=tv" replace /> },
          { path: 'loose', element: guarded(<LoosePage />) },
          { path: 'coming-up', element: guarded(<SoonPage />) },
          { path: 'left', element: guarded(<LeftPage />) },
          { path: 'settings/:section?/:sub?', element: guarded(<SettingsPage />) },
          { path: 'addons', element: guarded(<AddonsPage />) },
          { path: 'addons/:addon', element: guarded(<AddonPage />) },
          { path: 'addons/:addon/about', element: guarded(<AddonAbout />) },
          { path: 'addons/:addon/t/:item', element: guarded(<AddonTitlePage />) },
          { path: 'dev', element: guarded(<DevPage />) },
          // public: the auth screen links here, signed out
          ...(['terms', 'privacy', 'credits', 'guidelines'] as const).map(path => ({
            path,
            element: (
              <Suspense fallback={<div className="h-full w-full bg-ground" />}>
                <LegalPage which={path === 'guidelines' ? 'guide' : path} />
              </Suspense>
            )
          })),
          // A handle, with its @ kept in the param: react-router only turns `:name`
          // into a parameter when it is a whole path segment, so `@:name` would match
          // nothing but that literal text. Static routes outrank this one, so /home
          // and /games/1 are never read as handles.
          //
          // /profile is deliberately NOT a route of its own. It resolves here too, and
          // because it is the same route the redirect to /@name keeps the component
          // mounted — a static route would unmount it and fetch the profile twice.
          // notifications are a panel now; an old link opens home with it open
          { path: 'notifications', element: <Navigate to="/home" replace state={{ notes: true }} /> },
          { path: ':handle/addons/:addon', element: guarded(<SharedPage />) },
          { path: ':handle', element: guarded(<ProfilePage />) },
          // anything deeper than one segment that matched nothing above
          { path: '*', element: guarded(<NotFound />) }
        ]
      }
    ]
  }
]);
