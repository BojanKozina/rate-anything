import { useEffect, useRef, useState } from 'react';

const MS = 560;
/** The moment it is smallest, and changes colour. */
const TURN = 0.4;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * An icon that shrinks to a dot, turns, and springs back, after React Bits' Pulse Heart.
 * Only a press starts it (`beat`): a value that arrives from the server just shows.
 */
export function usePulse(on: boolean) {
  const ref = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [held, setHeld] = useState<boolean | null>(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const beat = () => {
    if (!ref.current?.animate || still()) return;
    clearTimeout(timer.current);
    setHeld(held ?? on);
    timer.current = setTimeout(() => setHeld(null), MS * TURN);
    ref.current.getAnimations().forEach(a => a.cancel());
    ref.current.animate([
      { transform: 'scale(1)', easing: 'cubic-bezier(.33,1,.68,1)' },
      { transform: 'scale(.3)', offset: TURN, easing: 'cubic-bezier(.34,1.8,.64,1)' },
      { transform: 'scale(1)' }
    ], MS);
  };
  return { /** Goes on an inline-block around the icon. */ ref, /** What the icon shows right now. */ shown: held ?? on, turning: held !== null, beat };
}
