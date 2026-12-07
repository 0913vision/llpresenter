import {expect, it} from 'vitest';
import {alignFrames, type Alignment} from '@core/canvas';

const canvas = {x: 0, y: 0, w: 1920, h: 1080};
const a = {id: 'a', frame: {x: 40, y: 100, w: 100, h: 80}};
const b = {id: 'b', frame: {x: 250, y: 250, w: 60, h: 90}};
const c = {id: 'c', frame: {x: 175, y: 210, w: 30, h: 30}};
const d = {id: 'd', frame: {x: 340, y: 450, w: 80, h: 40}};

it.each<readonly [Alignment, number, number]>([
  ['left', 0, 100],
  ['center', 910, 100],
  ['right', 1820, 100],
  ['top', 40, 0],
  ['middle', 40, 500],
  ['bottom', 40, 1000],
])('aligns one object to the canvas with %s', (command, x, y) => {
  expect(alignFrames(command, [a], canvas)).toEqual([
    {id: 'a', frame: {...a.frame, x, y}},
  ]);
});

it('aligns multiple objects to their bounds and preserves their sizes', () => {
  expect(alignFrames('right', [a, b], canvas)).toEqual([
    {id: 'a', frame: {...a.frame, x: 210}},
    b,
  ]);
  expect(alignFrames('middle', [a, b], canvas)).toEqual([
    {id: 'a', frame: {...a.frame, y: 180}},
    {id: 'b', frame: {...b.frame, y: 175}},
  ]);
});

it('distributes unequal sizes by their gaps in position order', () => {
  expect(alignFrames('distributeX', [b, a, c], canvas)).toEqual([
    a,
    {id: 'c', frame: {...c.frame, x: 180}},
    b,
  ]);
  expect(alignFrames('distributeY', [d, c, b, a], canvas)).toEqual([
    a,
    {id: 'c', frame: {...c.frame, y: 230}},
    {id: 'b', frame: {...b.frame, y: 310}},
    d,
  ]);
});

it('refuses alignment without a selection and spacing with fewer than three', () => {
  expect(alignFrames('left', [], canvas)).toEqual([]);
  expect(alignFrames('distributeX', [a], canvas)).toEqual([]);
  expect(alignFrames('distributeY', [a, b], canvas)).toEqual([]);
});
