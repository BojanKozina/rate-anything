import { Suspense, lazy } from 'react';
import { Navigate, createHashRouter } from 'react-router';
import AppLayout from './layout/AppLayout';
import AuthPage from '@/features/auth/AuthPage';
import RequireAuth from '@/features/auth/RequireAuth';

// Everything behind the login pulls in the WebGL backgrounds, the dock and the icon
// pack. Splitting them keeps the auth screen — the only thing a cold start renders —
// off that payload.
const HomePage = lazy(() => import('@/features/home/HomePage'));
const MediaDetailsPage = lazy(() => import('@/features/media/MediaDetailsPage'));
const ProfilePage = lazy(() => import('@/features/profile/ProfilePage'));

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
    children: [
      { index: true, element: <AuthPage /> },
      { path: 'games/:id', element: guarded(<MediaDetailsPage type="game" />) },
      { path: 'movies/:id', element: guarded(<MediaDetailsPage type="movie" />) },
      { path: 'books/:id', element: guarded(<MediaDetailsPage type="book" />) },
      { path: 'home', element: guarded(<HomePage />) },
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
      { path: ':handle', element: guarded(<ProfilePage />) }
    ]
  }
]);
