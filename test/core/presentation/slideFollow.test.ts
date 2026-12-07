import {expect, it} from 'vitest';
import {slideFollowTop} from '@core/presentation';

const view = {top: 200, height: 400};

it.each([
  {move: null, top: 601, bottom: 701, expected: null},
  {move: 'other', top: 199, bottom: 300, expected: 89.5},
  {move: 'other', top: 500, bottom: 601, expected: 390.5},
  {move: 'other', top: 500, bottom: 600, expected: null},
  {move: 'down', top: 330, bottom: 510, expected: null},
  {move: 'down', top: 331, bottom: 511, expected: 261},
  {move: 'down', top: 200, bottom: 300, expected: null},
] as const)(
  'follows $move at $top–$bottom to $expected',
  ({move, top, bottom, expected}) => {
    expect(slideFollowTop({top, bottom}, view, move)).toBe(expected);
  },
);
