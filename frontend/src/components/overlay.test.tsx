// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, expect, it, vi } from 'vitest';
import { keyTaken, useDialog } from './overlay';

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

function Dialog({ onClose, modal, children }: { onClose: () => void; modal?: boolean; children: React.ReactNode }) {
  return <div ref={useDialog(true, onClose)} aria-modal={modal}>{children}</div>;
}
const press = (key: string) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => void document.activeElement!.dispatchEvent(e));
  return e;
};

it('only the innermost dialog answers Escape and Tab, and Tab skips what arrows reach', () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const outer = vi.fn();
  const inner = vi.fn();
  const draw = (nested: boolean) =>
    act(() => root.render(
      <Dialog onClose={outer}>
        <button>Out</button>
        {nested && <Dialog onClose={inner}><button>First</button><button>Last</button><button tabIndex={-1}>Roving</button></Dialog>}
      </Dialog>
    ));
  draw(false);
  draw(true);
  expect(document.activeElement!.textContent).toBe('First');
  (document.activeElement!.nextElementSibling as HTMLElement).focus();
  press('Tab');
  expect(document.activeElement!.textContent).toBe('First');
  press('Escape');
  expect([inner.mock.calls.length, outer.mock.calls.length]).toEqual([1, 0]);
  draw(false);
  press('Escape');
  expect(outer).toHaveBeenCalledTimes(1);
  act(() => root.unmount());
  host.remove();
});

it('a page shortcut keeps off a key that was used, or that belongs to a dialog', () => {
  const key = () => new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true });
  expect(keyTaken(key())).toBe(false);
  const used = key();
  used.preventDefault();
  expect(keyTaken(used)).toBe(true);
  document.body.innerHTML = '<div aria-modal="true"></div>';
  expect(keyTaken(key())).toBe(true);
  document.body.innerHTML = '';
});
