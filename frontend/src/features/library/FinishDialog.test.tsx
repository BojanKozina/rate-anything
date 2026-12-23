// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, expect, it, vi } from 'vitest';
import { FinishDialog } from './FinishDialog';

vi.mock('@/lib/supabaseClient', () => ({ supabase: {} }));
beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

const mark = (rating: number | undefined, stars: number[]) => {
  const onPick = vi.fn();
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  act(() => root.render(<FinishDialog item={{ title: 'Hades', type: 'game', releaseDate: null }} rating={rating} onClose={() => {}} onPick={onPick} />));
  for (const n of stars) act(() => host.querySelector<HTMLElement>(`[aria-label="Rate ${n} of 5"]`)!.click());
  act(() => [...host.querySelectorAll('button')].find(b => b.textContent!.startsWith('Mark'))!.click());
  act(() => root.unmount());
  host.remove();
  return onPick.mock.calls[0].slice(1);
};

it('hands over stars only when they were changed here', () => {
  expect(mark(0, [])).toEqual([]);
  expect(mark(0, [4])).toEqual([4]);
  expect(mark(0, [4, 4])).toEqual([]);
  expect(mark(3, [3])).toEqual([null]);
});
