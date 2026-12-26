// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import TitleBar from './TitleBar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('acts when the mouse is let go, so the window behind never gets half a click', async () => {
  const saucer = { maximized: vi.fn(async () => true), maximize: vi.fn(async () => {}), minimize: vi.fn(async () => {}), close: vi.fn(async () => {}) };
  window.saucer = saucer;
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => root.render(<TitleBar />));
  // saucer acts on the press itself for anything with one of these
  expect(host.querySelector('button[data-webview-close],button[data-webview-minimize],button[data-webview-maximize]')).toBeNull();
  for (const [name, fn, arg] of [['Minimise', saucer.minimize, [true]], ['Restore down', saucer.maximize, [false]], ['Close', saucer.close, []]] as const) {
    await act(async () => host.querySelector<HTMLElement>(`[aria-label="${name}"]`)!.click());
    expect(fn).toHaveBeenCalledExactlyOnceWith(...arg);
  }
  await act(async () => root.unmount());
  delete window.saucer;
});
