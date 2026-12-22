import { describe, expect, it } from 'vitest';
import { mainColour, readable } from './coverTint';

const px = (...runs: [number, number, number, number][]) =>
  runs.flatMap(([n, r, g, b]) => Array.from({ length: n }, () => [r, g, b, 255]).flat());

const lightness = (css: string) => Number(/(\d+)%\)$/.exec(css)![1]);

describe('the colour behind a cover', () => {
  it('prefers a vivid colour over a slightly more common grey', () => {
    expect(mainColour(px([60, 90, 90, 90], [45, 200, 40, 40]))).toEqual([200, 40, 40]);
  });

  it('is always dark enough for light text, white and yellow covers included', () => {
    for (const c of [[255, 255, 255], [255, 230, 0], [0, 0, 0], [91, 155, 255]] as [number, number, number][]) {
      expect(lightness(readable(c))).toBeGreaterThanOrEqual(19);
      expect(lightness(readable(c))).toBeLessThanOrEqual(30);
    }
  });

  it('keeps the hue', () => {
    expect(readable([200, 40, 40])).toMatch(/^hsl\(0 /);
    expect(readable([40, 40, 200])).toMatch(/^hsl\(240 /);
  });
});
