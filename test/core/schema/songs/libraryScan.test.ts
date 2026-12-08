import {expect, it} from 'vitest';
import {parseLibraryScan} from '@core/schema/songs/libraryScan';

it('accepts only a completed or failed scan', () => {
  expect(parseLibraryScan('done')).toEqual({ok: true, value: 'done'});
  expect(parseLibraryScan('failed')).toEqual({ok: true, value: 'failed'});
  expect(parseLibraryScan('running').ok).toBe(false);
  expect(parseLibraryScan(null).ok).toBe(false);
});
