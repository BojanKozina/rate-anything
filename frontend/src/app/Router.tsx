import { Suspense, lazy } from 'react';
import { createHashRouter } from 'react-router';
import AppLayout from './layout/AppLayout';
import AuthPage from '@/features/auth/AuthPage';
import RequireAuth from '@/features/auth/RequireAuth';

// Everything behind the login pulls in the WebGL backgrounds, the dock and the icon
// pack. Splitting them keeps the auth screen — the only thing a cold start renders —
// off that payload.
const HomePage = lazy(() => import('@/features/home/HomePage'));
const MediaDetailsPage = lazy(() => import('@/features/media/MediaDetailsPage'));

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
      // no search wired for books yet, but a row added by hand still has a page
      { path: 'books/:id', element: guarded(<MediaDetailsPage type="book" />) },
      { path: 'home', element: guarded(<HomePage />) }
    ]
  }
]);
