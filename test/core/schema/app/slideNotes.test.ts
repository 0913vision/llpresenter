import {describe, expect, it} from 'vitest';
import {
  parseNotesDetached,
  parseNotesDrag,
  parseNotesPoint,
  parseNotesTearOff,
  parseNotesZone,
} from '@core/schema/app/slideNotes';
describe('parseNotesDetached', () => {
  it.each([true, false])('accepts a window state of %s', value => {
    expect(parseNotesDetached(value)).toEqual({ok: true, value});
  });

  it('rejects a non-boolean window state', () => {
    expect(parseNotesDetached('true').ok).toBe(false);
  });
});

describe('slide notes drag messages', () => {
  it('accepts a negative screen coordinate and explicit clearing of the dock zone', () => {
    const point = {x: -1140, y: 40};
    expect(parseNotesTearOff({offset: point, threshold: 100}).ok).toBe(true);
    expect(parseNotesPoint(point)).toEqual({ok: true, value: point});
    expect(parseNotesDrag({phase: 'drop', point}).ok).toBe(true);
    expect(parseNotesZone(null)).toEqual({ok: true, value: null});
    expect(parseNotesZone({...point, width: 420, height: 800}).ok).toBe(true);
  });

  it('rejects fractional or extreme coordinates, an unknown phase, and a zero-sized zone', () => {
    expect(parseNotesTearOff({offset: {x: 1, y: 2}, threshold: -1}).ok).toBe(
      false,
    );
    expect(parseNotesPoint({x: 10.5, y: 2}).ok).toBe(false);
    expect(parseNotesPoint({x: 12345678, y: 2}).ok).toBe(false);
    expect(parseNotesDrag({phase: 'hover', point: {x: 1, y: 2}}).ok).toBe(
      false,
    );
    expect(parseNotesZone({x: 0, y: 0, width: 0, height: 4}).ok).toBe(false);
  });
});
