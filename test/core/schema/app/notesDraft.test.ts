import {describe, expect, it} from 'vitest';
import {parseNotesSnapshot} from '@core/schema/app/notesDraft';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';

describe('parseNotesSnapshot', () => {
  it.each([{current: null}, {current: 'First line\nSecond line'}])(
    'accepts a current note or an empty live state',
    value => expect(parseNotesSnapshot(value)).toEqual({ok: true, value}),
  );

  it.each([{}, {current: 1}, {current: 'x'.repeat(SLIDE_LIMITS.notes + 1)}])(
    'rejects a missing, non-text or oversized note',
    value => expect(parseNotesSnapshot(value).ok).toBe(false),
  );
});
