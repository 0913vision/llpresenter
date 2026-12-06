import * as v from 'valibot';
import {describe, expect, it} from 'vitest';
import {SLIDE_LIMITS, slideSchema} from '@core/schema/slides/slide';
import {lyricsSlide} from '@fixtures/core/slides';

describe('slide notes', () => {
  it('preserves a multiline note and accepts existing slides', () => {
    const slide = lyricsSlide(1, 'Lyrics');
    expect(v.parse(slideSchema, slide)).toEqual(slide);
    const edited = {...slide, notes: '첫 줄\n다음 줄'};
    expect(v.parse(slideSchema, edited)).toEqual(edited);
  });

  it('rejects a note exceeding the slide limit or a non-text note', () => {
    const slide = lyricsSlide(1, 'Lyrics');
    for (const notes of ['x'.repeat(SLIDE_LIMITS.notes + 1), null, 42]) {
      expect(v.safeParse(slideSchema, {...slide, notes}).success).toBe(false);
    }
  });
});
