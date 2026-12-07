import {expect, it} from 'vitest';
import {inNotesZone, isNotesDrag, pastNotesZone} from '@core/app';

it('hits only the sidebar, including its upper-left corner on a negative display', () => {
  const zone = {x: -400, y: 20, width: 200, height: 500};
  expect(inNotesZone(zone, {x: -400, y: 20})).toBe(true);
  expect(inNotesZone(zone, {x: -201, y: 519})).toBe(true);
  expect(inNotesZone(zone, {x: -200, y: 519})).toBe(false);
  expect(inNotesZone(zone, {x: -201, y: 520})).toBe(false);
  expect(inNotesZone(null, {x: -400, y: 20})).toBe(false);
});

it('uses a movement threshold for title drags', () => {
  const start = {x: 100, y: 100};
  expect(isNotesDrag(start, {x: 102, y: 102})).toBe(false);
  expect(isNotesDrag(start, {x: 94, y: 100})).toBe(true);
});

it('tears off only after crossing the sidebar edge by the drag threshold', () => {
  const zone = {x: -400, y: 20, width: 200, height: 500};
  expect(pastNotesZone(zone, {x: -250, y: 350})).toBe(false);
  expect(pastNotesZone(zone, {x: -403, y: 350})).toBe(false);
  expect(pastNotesZone(zone, {x: -406, y: 350})).toBe(true);
  expect(pastNotesZone(zone, {x: -196, y: 515})).toBe(false);
  expect(pastNotesZone(zone, {x: -196, y: 525})).toBe(true);
});
