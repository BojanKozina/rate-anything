import { useRef } from 'react';
import { Outlet } from 'react-router';
import TitleBar from './TitleBar';


export default function AppLayout() {
  const contentRef = useRef<HTMLDivElement>(null);

  return (
    <>

      <div className="relative flex h-screen flex-col">
        <TitleBar />

        <main ref={contentRef} className="relative flex-1 overflow-hidden">

          <div className="h-full overflow-y-auto overscroll-contain [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin">
            <Outlet /> 
          </div>

        </main>
      </div>
    </>
  );
}