// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router';
import { expect, it, vi } from 'vitest';

vi.mock('@/features/discover/api', () => ({ fetchConstellation: vi.fn() }));
import { MainTopNav } from './MainTopNav';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let at = '';
function Where() {
  const { pathname, state } = useLocation();
  at = `${pathname} ${JSON.stringify(state)}`;
  return null;
}

it('lights the tab the history entry names, and none on other pages', async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () =>
    root.render(<MemoryRouter initialEntries={['/settings']}><MainTopNav /><Where /></MemoryRouter>)
  );
  const lit = () => host.querySelector('[aria-current="page"]')?.textContent ?? null;
  const press = (label: string) =>
    act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === label)!.click());

  expect(lit()).toBeNull();
  await press('Books');
  expect(at).toBe('/home {"page":3}');
  expect(lit()).toBe('Books');
  await press('Discover');
  expect(lit()).toBe('Discover');
  await press('More');
  expect([...host.querySelectorAll('[role=menuitem]')].map(b => b.textContent)).toEqual(['Coming up', 'Loose ends']);
  await press('Coming up');
  expect(at).toBe('/coming-up null');
  expect(lit()).toBe('More');
  await press('Add-ons');
  await press('All add-ons');
  expect(at).toBe('/addons null');
  expect(lit()).toBe('Add-ons');
  await act(async () => root.unmount());
});
