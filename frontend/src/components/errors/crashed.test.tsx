// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Outlet, RouterProvider, createMemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import { Crashed } from './pages';

it('a page that crashes leaves the frame around it, and Back home gets out of it', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const Broken = () => { throw new Error('boom'); };
  const router = createMemoryRouter([{ path: '/', element: <><b>FRAME</b><Outlet /></>, children: [
    { errorElement: <Crashed />, children: [{ path: 'broken', element: <Broken /> }, { path: 'home', element: <p>HOME</p> }] }
  ] }], { initialEntries: ['/broken'] });
  const host = document.createElement('div');
  await act(async () => createRoot(host).render(<RouterProvider router={router} />));
  expect(host.textContent).toContain('FRAME');
  expect(host.textContent).toContain('Something broke');
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === 'Back home')!.click());
  expect(host.textContent).toBe('FRAMEHOME');
});
