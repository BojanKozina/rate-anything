import { createHashRouter } from 'react-router';
import AppLayout from './layout/AppLayout';
import AuthPage from '@/features/auth/AuthPage';
import RequireAuth from '@/features/auth/RequireAuth';
import HomePage from '@/features/home/HomePage';

export const router = createHashRouter([
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <AuthPage /> },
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
