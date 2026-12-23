import { expect, it } from 'vitest';
import { sharpShot } from './labels';

it('asks each source for its sharpest screenshot, and leaves other addresses alone', () => {
  expect(sharpShot('https://images.igdb.com/igdb/image/upload/t_screenshot_big/ab1.jpg')).toBe('https://images.igdb.com/igdb/image/upload/t_1080p/ab1.jpg');
  expect(sharpShot('https://images.igdb.com/igdb/image/upload/t_1080p/ab1.jpg')).toBe('https://images.igdb.com/igdb/image/upload/t_1080p/ab1.jpg');
  expect(sharpShot('https://image.tmdb.org/t/p/w1280/x.jpg')).toBe('https://image.tmdb.org/t/p/original/x.jpg');
  expect(sharpShot('https://example.com/w1280/x.jpg')).toBe('https://example.com/w1280/x.jpg');
});
