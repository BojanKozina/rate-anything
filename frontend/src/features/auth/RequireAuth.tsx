import { Navigate } from 'react-router';
import type { ReactNode } from 'react';
import { useSession } from './useSession';

export default function RequireAuth({ children }: { children: ReactNode }) {
  const signedIn = useSession();
  if (signedIn === null) return <div className="h-full w-full bg-[#060608]" />;
  return signedIn ? <>{children}</> : <Navigate to="/" replace />;
}
