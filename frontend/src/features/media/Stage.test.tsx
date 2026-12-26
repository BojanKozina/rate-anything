// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import type { Asset } from '@/features/library/api';
import { Stage } from './Stage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('leads back to the only trailer after a screenshot', async () => {
  const box = document.body.appendChild(document.createElement('div'));
  const root = createRoot(box);
  const trailer = { id: 1, path: 'https://www.youtube.com/watch?v=abc', name: 'Trailer' } as Asset;
  const shot = { id: 2, path: 'https://x/a.jpg', name: null } as Asset;
  await act(async () => root.render(<Stage type="game" trailers={[trailer]} shots={[shot]} />));
  const click = (label: string) => act(async () => box.querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click());
  await click('Screenshot 1');
  expect(box.querySelector('[aria-label="Play Trailer"]')).toBeNull();
  await act(async () => [...box.querySelectorAll('button')].find(b => b.textContent === 'Trailer')!.click());
  expect(box.querySelector('[aria-label="Play Trailer"]')).not.toBeNull();
  await act(async () => root.unmount());
});
