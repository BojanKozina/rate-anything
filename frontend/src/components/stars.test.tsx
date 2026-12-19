// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { StarPicker } from './stars';

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

describe('StarPicker keyboard', () => {
  it('has one tab stop and moves by half stars with arrows, Home and End', async () => {
    const onPick = vi.fn();
    const onHover = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(<StarPicker value={3} onPick={onPick} onHover={onHover} />));

    const stops = [...host.querySelectorAll<HTMLButtonElement>('button')].filter(b => b.tabIndex === 0);
    expect(stops.map(b => b.dataset.n)).toEqual(['3']);

    const group = host.querySelector('[role="radiogroup"]')!;
    const press = async (key: string) =>
      act(async () => {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      });
    stops[0].focus();
    await press('ArrowRight');
    expect((document.activeElement as HTMLElement).dataset.n).toBe('3.5');
    await press('ArrowLeft');
    await press('ArrowLeft');
    expect((document.activeElement as HTMLElement).dataset.n).toBe('2.5');
    await press('End');
    expect((document.activeElement as HTMLElement).dataset.n).toBe('5');
    await press('ArrowRight');
    expect((document.activeElement as HTMLElement).dataset.n).toBe('5');
    await press('Home');
    expect((document.activeElement as HTMLElement).dataset.n).toBe('0.5');
    expect(onHover).toHaveBeenLastCalledWith(0.5);
    expect(group.contains(document.activeElement)).toBe(true);
    expect(onPick).not.toHaveBeenCalled();

    await act(async () => (document.activeElement as HTMLButtonElement).click());
    expect(onPick).toHaveBeenCalledWith(0.5);
    act(() => root.unmount());
    host.remove();
  });
});
