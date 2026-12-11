import { Outlet, useLocation } from 'react-router';
import { useScrollMemory } from '@/components/scrollMemory';
import TitleBar from './TitleBar';

export default function AppLayout() {
  // Every page that scrolls here keeps its place. The home does not scroll in this
  // box — it fills it and scrolls inside itself — so it remembers its own.
  const scroller = useScrollMemory<HTMLDivElement>(useLocation().pathname);

  return (
    <div className="relative flex h-screen flex-col">
      <TitleBar />

      <main className="relative flex-1 overflow-hidden">
        <div
          ref={scroller}
          className="h-full overflow-y-auto overscroll-contain [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin"
        >
          <Outlet />
        </div>
      </main>
    </div>
  );
}
