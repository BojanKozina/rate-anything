import { inFlight } from '@/lib/netStatus';

const seen = (img: HTMLImageElement) => {
  const r = img.getBoundingClientRect();
  return r.width > 0 && r.top < innerHeight && r.bottom > 0;
};
const waiting = () => inFlight() > 0 || [...document.images].some(img => !img.complete && seen(img));

/**
 * Calls `done` once the page on screen has its answers and pictures. It has to stay quiet for
 * a moment first: one answer often leads to the next question. Returns how to stop waiting.
 */
export function whenSettled(done: () => void): () => void {
  let quiet = 0;
  const timer = setInterval(() => {
    quiet = waiting() ? 0 : quiet + 1;
    if (quiet < 3) return;
    clearInterval(timer);
    done();
  }, 80);
  return () => clearInterval(timer);
}

/** How long loading usually takes, in seconds. */
const USUAL = 2.6;
/**
 * The loader's box, from 0 to 1: an even pace for as long as loading usually takes, slower and
 * slower near the end when it takes longer, and on to the end once everything is there.
 */
export function grow(box: { at: number; speed: number }, dt: number, loaded: boolean) {
  const pace = loaded ? 1 : Math.min(1, (1 - box.at) / 0.15) / USUAL;
  // it picks up speed gently, but slows down at once or it would run past the end
  const speed = Math.min(pace, box.speed + (pace - box.speed) * Math.min(1, dt * 8));
  return { at: Math.min(1, box.at + speed * dt), speed };
}
