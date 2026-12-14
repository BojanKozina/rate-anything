// @vitest-environment jsdom
/**
 * The app's scroll box outlives every route, so it has to be put somewhere on each
 * navigation — including the top, for a page that was never scrolled.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { useScrollMemory } from './scrollMemory';

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

let host: HTMLDivElement;
let root: Root;
let box: HTMLDivElement | null = null;

function Box({ path }: { path: string }) {
  const ref = useScrollMemory<HTMLDivElement>(path);
  return (
    <div
      ref={el => {
        ref.current = el;
        box = el;
      }}
    />
  );
}

const show = (path: string) => act(() => root.render(<Box path={path} />));
const scrollTo = (top: number) => {
  box!.scrollTop = top;
  box!.dispatchEvent(new Event('scroll'));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'requestAnimationFrame'] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

it('opens a page nobody has scrolled at the top, not where the last one was left', async () => {
  await show('/games/1');
  vi.advanceTimersByTime(700);
  scrollTo(1500);
  await show('/@noor');
  expect(box!.scrollTop).toBe(0);
});

it('goes back up to a saved place, not only down to one', async () => {
  await show('/home');
  vi.advanceTimersByTime(700);
  scrollTo(400);
  await show('/games/2');
  vi.advanceTimersByTime(700);
  scrollTo(1500);
  await show('/home');
  expect(box!.scrollTop).toBe(400);
});
