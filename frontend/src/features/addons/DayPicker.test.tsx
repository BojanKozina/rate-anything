// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
vi.mock('@/lib/supabaseClient', () => ({ supabase: {} }));
import { DayPicker } from './DayPicker';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('moves by month, keeps to days that exist, picks one and takes it off again', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const onPick = vi.fn();
  await act(async () => root.render(<DayPicker value="2024-01-31" onPick={onPick} />));
  const button = (name: string) => [...host.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? b.textContent) === name)!;
  const click = (name: string) => act(async () => button(name).click());

  await click('31 January 2024');
  await click('Next month');
  expect(host.querySelectorAll('[data-day]').length).toBe(29);
  expect(host.querySelector('[data-day][tabindex="0"]')!.getAttribute('data-day')).toBe('2024-02-29');
  // 1 February 2024 was a Thursday, the fourth column from Monday
  expect((host.querySelector('[data-day="2024-02-01"]') as HTMLElement).style.gridColumnStart).toBe('4');
  await click('10 February 2024');
  expect(onPick).toHaveBeenLastCalledWith('2024-02-10');
  expect(host.querySelector('[role=dialog]')).toBeNull();

  await click('31 January 2024');
  await click('No date');
  expect(onPick).toHaveBeenLastCalledWith(null);
  await act(async () => root.unmount());
});
