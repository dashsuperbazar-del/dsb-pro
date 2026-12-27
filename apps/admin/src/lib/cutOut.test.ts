import { expect, test } from 'vitest';
import { cutArea } from './cutOut';

// 0113: "with a small cut out of bill image of particular item it couldn't read".
test('the cut-out is the line with a little around it, inside the photo', () => {
  expect(cutArea({ page: 1, top: 10, bottom: 14, left: 20, right: 60 }, 1000, 2000)).toEqual({
    w: 1000,
    h: 2000,
    x: 185,
    y: 170,
    wide: 430,
    tall: 140,
  });
  expect(cutArea({ page: 1, top: 0, bottom: 100, left: 0, right: 100 }, 1000, 2000)).toMatchObject({
    x: 0,
    y: 0,
    wide: 1000,
    tall: 2000,
  });
});
test('a strip of Claude has no sides: the whole width', () => {
  expect(cutArea({ page: 1, top: 10, bottom: 14 }, 1000, 2000)).toMatchObject({ x: 0, wide: 1000 });
});
test('a photo on its side is measured as it reads: turned upright', () => {
  const s = { page: 1, top: 10, bottom: 14, left: 0, right: 50 };
  expect(cutArea({ ...s, turn: 1 }, 1000, 2000)).toMatchObject({ w: 2000, h: 1000, wide: 1030 });
  expect(cutArea({ ...s, turn: 3 }, 1000, 2000)).toMatchObject({ w: 2000, h: 1000, tall: 70 });
  expect(cutArea({ ...s, turn: 2 }, 1000, 2000)).toMatchObject({ w: 1000, h: 2000 });
});
