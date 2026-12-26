// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HoldButton } from './HoldButton';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
const held = vi.fn();
const draw = (disabled = false) => act(() => root.render(<HoldButton label="Hold" busyLabel="…" busy={false} disabled={disabled} onHold={held} />));
const key = (type: string) => act(() => { document.querySelector('button')!.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', bubbles: true, cancelable: true })); });
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  held.mockClear();
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  vi.useRealTimers();
});

it('does nothing when it is let go early, and starts over', () => {
  draw();
  for (let i = 0; i < 3; i++) {
    key('keydown');
    wait(1000);
    key('keyup');
    wait(300);
  }
  expect(held).not.toHaveBeenCalled();
  key('keydown');
  wait(1600);
  expect(held).toHaveBeenCalledTimes(1);
});

it('can’t be held while it is not allowed yet', () => {
  draw(true);
  key('keydown');
  wait(3000);
  expect(held).not.toHaveBeenCalled();
});
