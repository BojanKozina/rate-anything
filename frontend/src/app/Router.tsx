import { createHashRouter } from 'react-router';
import AppLayout from './layout/AppLayout';
import AuthPage from '@/features/auth/AuthPage';
import RequireAuth from '@/features/auth/RequireAuth';
import HomePage from '@/features/home/HomePage';
import GameDetailsPage from '@/features/media/GameDetailsPage';

export const router = createHashRouter([
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <AuthPage /> },
      {
        path: 'games/:id',
        element: (
          <RequireAuth>
            <GameDetailsPage />
          </RequireAuth>
        )
      },
      {
        path: 'home',
        element: (
          <RequireAuth>
            <HomePage />
          </RequireAuth>
        )
      },
    ],
  },
]);
