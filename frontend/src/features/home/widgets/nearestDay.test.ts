// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { nearestDay } from './widgets';

it('finds the closest logged day within 12px, and nothing further away', () => {
  const box = document.createElement('div');
  box.innerHTML = '<span data-day="a" role="button"></span><span data-day="empty"></span><span data-day="b" role="button"></span>';
  // 10px squares, 12px apart
  [...box.children].forEach((el, i) => {
    el.getBoundingClientRect = () => ({ left: i * 12, right: i * 12 + 10, top: 0, bottom: 10 }) as DOMRect;
  });
  expect(nearestDay(box, 11, 5)?.dataset.day).toBe('a');
  expect(nearestDay(box, 22, 5)?.dataset.day).toBe('b');
  expect(nearestDay(box, 5, 18)).toBeNull();
});
