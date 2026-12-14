import { expect, test } from 'vitest';
import { mixDivisor, projectLayout, snapStart } from '../src/features/merger/project-audio';

test('timeline duration includes gaps, offsets and overlaps independently of row order', () => {
  const tracks = [{ key: 'b', start: 2, duration: 3 }, { key: 'a', start: 0, duration: 4 }, { key: 'c', start: 7, duration: 1 }];
  expect(projectLayout(tracks).duration).toBe(8);
  expect(projectLayout([...tracks].reverse()).duration).toBe(8);
  expect(projectLayout([]).duration).toBe(0);
});

test('gain follows peak audible overlap and treats touching edges as adjacent', () => {
  expect(mixDivisor([{ start: 0, duration: 2 }, { start: 2, duration: 2 }])).toBe(1);
  expect(mixDivisor([{ start: 0, duration: 2 }, { start: 1, duration: 2 }])).toBe(2);
  expect(mixDivisor([{ start: 0, duration: 2 }, { start: 1, duration: 2, muted: true }])).toBe(1);
});

test('either clip edge snaps to a nearby boundary and positions stay within the project limit', () => {
  expect(snapStart(4.96, 2, [5], .1)).toBe(5);
  expect(snapStart(2.96, 2, [5], .1)).toBe(3);
  expect(snapStart(2.96, 2, [], 0)).toBe(2.96);
  expect(snapStart(-1, 2, [], 0)).toBe(0);
  expect(snapStart(899, 2, [], 0)).toBe(898);
});
