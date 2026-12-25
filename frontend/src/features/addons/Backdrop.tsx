import { useCovered } from '@/app/layout/openAdd';
import Grainient from '@/components/Grainient';
import PatternWaves from '@/components/PatternWaves';
import Scanner from '@/components/Scanner';
import type { Addon } from './contract';
import { glow } from './home';

const GROUND = '#0d0b0c';

/** The same moving backgrounds the rest of the app has, in the add-on's colour. Its page has to be `isolate`. */
export function Backdrop({ addon }: { addon: Addon }) {
  const [deep, dark, mid, bright] = glow(addon.color);
  // it rests while the search lies over it
  const still = useCovered();
  const line = addon.color ?? '#b7aeae';
  return (
    <div aria-hidden className="pointer-events-none sticky top-0 -z-10 h-0">
      <div className="absolute inset-x-0 top-0 h-[calc(100vh-28px-var(--bar-h))] overflow-hidden bg-ground">
        {addon.backdrop === 'silk' && <Grainient className="h-full w-full" colors={[deep, dark, mid, bright, mid]} speed={still ? 0 : 0.4} grainAnimated={!still} interactive={false} />}
        {addon.backdrop === 'waves' && (
          <>
            <span className="absolute inset-0" style={{ background: dark }} />
            <PatternWaves color={line} backgroundColor={dark} markSize={0.6} opacity={0.5} speed={0.3} paused={still} interactive={false} />
          </>
        )}
        {addon.backdrop === 'lines' && (
          <>
            <span className="absolute inset-0" style={{ background: dark }} />
            <Scanner color1={line} color2={mid} color3="#ffffff" speed={still ? 0 : 0.5} sweepSpeed={still ? 0 : 0.08} sweepWidth={1.6} trail={0.49} ripple={0.39} bandDensity={9.5} glow={0.6}
                     scanDirection="vertical" colorSpread={0.35} scanline={false} mouseInteraction={false} clickEffect="none" reverse scale={1.5} frequency={1.85} lineWidth={1.2}
                     brightness={0.8} vignette={0.3} grain grainIntensity={0.04} opacity={0.45} lightMode={false} />
          </>
        )}
        {addon.backdrop === 'rings' && (
          <div className="h-full" style={{ background: dark }}>
            {[['130%', 60, 0.5, 40], ['104%', 3, 0.5, 2], ['78%', 30, 0.4, 24], ['52%', 2, 0.6, 1]].map(([w, border, opacity, blur], i) => (
              <span key={i} className="absolute left-[78%] top-[30%] aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border-solid"
                    style={{ width: w, borderWidth: border, borderColor: i % 2 ? line : bright, opacity, filter: `blur(${blur}px)` }} />
            ))}
          </div>
        )}
        <span className="absolute inset-0" style={{ background: `linear-gradient(180deg, transparent 35%, ${GROUND}99 100%)` }} />
      </div>
    </div>
  );
}
