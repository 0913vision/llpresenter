import {describe, expect, it} from 'vitest';
import {
  assignHotKey,
  changeSlides,
  moveSlides,
  pasteSlides,
  removeSlides,
  replacePassage,
  replaceVerse,
  slidesText,
  withBackground,
  withLabel,
  withNext,
  withText,
  withTheme,
  withTransition,
} from '@core/slides/edits';
import {createMediaId} from '@core/schema/common/ids';
import {SCORE_THEME_IDS} from '@core/theme/builtIn/ids';
import {withHideNext} from '@core/slides/nextText';
import {continues, withContinued} from '@core/slides/continued';
import type {Slide} from '@core/schema/slides/slide';
import {lyricsSlide, slideId, verseOf} from '@fixtures/core/slides';

const MEDIA = '00000000-0000-4000-8000-000000000601';

const slides = [1, 2, 3, 4].map(number => lyricsSlide(number, `${number}`));
function lyrics(list: readonly Slide[]) {
  return list.map(slide => slide.texts['가사']).join('');
}

describe('slide edits', () => {
  it('moves slides together to a gap of the list', () => {
    const picked = new Set([slideId(1), slideId(3)]);
    expect(lyrics(moveSlides(slides, picked, 4))).toBe('2413');
    expect(lyrics(moveSlides(slides, new Set([slideId(4)]), 0))).toBe('4123');
  });

  it('gives pasted slides ids of their own and no hot key', () => {
    const {slides: pasted, added} = pasteSlides(slides, 1, [
      lyricsSlide(1, 'x', {hotKey: 'KeyQ'}),
    ]);
    expect(added).toEqual([pasted[1]]);
    expect(lyrics(pasted)).toBe('1x234');
    expect(pasted[1]?.id).not.toBe(slideId(1));
    expect(pasted[1]).not.toHaveProperty('hotKey');
  });

  it('removes slides', () => {
    expect(lyrics(removeSlides(slides, new Set([slideId(2)])))).toBe('134');
  });

  it('keeps a hot key on one slide', () => {
    const keyed = assignHotKey(
      [lyricsSlide(1, '1', {hotKey: 'KeyQ'}), lyricsSlide(2, '2')],
      slideId(2),
      'KeyQ',
    );
    expect(keyed.map(slide => slide.hotKey)).toEqual([undefined, 'KeyQ']);
  });

  it('keeps the (계속) of a part when its text changes, and turns it on and off on its own', () => {
    const part = {...lyricsSlide(1, '본문'), continued: true as const};
    expect(withText(part, '본문', '새 본문').continued).toBe(true);
    expect(continues(withContinued(part, false))).toBe(false);
    expect(withContinued(part, false)).not.toHaveProperty('continued');
    expect(withContinued(part, true)).toBe(part);
    expect(withContinued(withContinued(part, false), true).continued).toBe(
      true,
    );
  });

  it('leaves out an empty text and an empty next text', () => {
    const slide = lyricsSlide(1, '가사', {next: '다음'});
    expect(withText(slide, '가사', '').texts).toEqual({});
    expect(withText(slide, '가사', '새 가사').texts).toEqual({가사: '새 가사'});
    expect(withNext(slide, '')).not.toHaveProperty('next');
  });

  it('reads as plain text with a blank row between slides', () => {
    expect(slidesText(slides.slice(0, 2))).toBe('1\n\n2');
  });
});

describe('slide fields', () => {
  const slide = lyricsSlide(1, '주 하나님');
  const background = {kind: 'media' as const, media: createMediaId(MEDIA)};
  const transition = {kind: 'wipe' as const, dir: 'left' as const, sec: 1};

  it('keeps the same slide when a label, theme, background or transition stays', () => {
    expect(withLabel(slide, '  ')).toBe(slide);
    expect(withTheme(slide, slide.theme)).toBe(slide);
    expect(withBackground(slide, undefined)).toBe(slide);
    expect(withTransition(slide, undefined)).toBe(slide);
    const shown = withBackground(slide, background);
    expect(withBackground(shown, {...background})).toBe(shown);
    const timed = withTransition(slide, transition);
    expect(withTransition(timed, {...transition})).toBe(timed);
  });

  it.each(Object.values(SCORE_THEME_IDS))(
    'keeps slide content when switching to score theme %s and back',
    theme => {
      const original = withBackground(withLabel(slide, 'Verse 1'), background);
      const score = withTheme(original, theme);
      expect(score).toEqual({...original, theme});
      expect(withTheme(score, original.theme)).toEqual(original);
    },
  );

  it('sets a trimmed label, a background and a transition, and takes them away', () => {
    const labelled = withLabel(slide, ' 1절 ');
    expect(labelled.label).toBe('1절');
    expect(withLabel(labelled, '').label).toBeUndefined();
    expect(
      withBackground(withBackground(slide, background), undefined),
    ).toEqual(slide);
    expect(withTransition(slide, transition).transition).toEqual(transition);
  });

  it('changes only the chosen slides, and gives the same list when none changes', () => {
    const list = [slide, lyricsSlide(2, '찬송')];
    const changed = changeSlides(list, new Set([slide.id]), entry =>
      withLabel(entry, '후렴'),
    );
    expect(changed[0]?.label).toBe('후렴');
    expect(changed[1]).toBe(list[1]);
    expect(
      changeSlides(list, new Set([slide.id]), entry => withLabel(entry, '')),
    ).toBe(list);
  });
});

describe('passage slides', () => {
  const title = lyricsSlide(1, '창세기 1장');
  const of = (number: number, text: string) =>
    lyricsSlide(number + 10, text, {verse: verseOf(number)});

  it('puts new slides where the slides of a verse are, and nothing for a verse that is not there', () => {
    const list = [title, of(16, 'a'), of(16, 'b'), of(17, 'c')];
    const replaced = replaceVerse(list, verseOf(16), [of(16, 'new')]);
    expect(replaced.map(entry => entry.texts['가사'])).toEqual([
      '창세기 1장',
      'new',
      'c',
    ]);
    expect(replaceVerse(list, verseOf(99), [])).toBe(list);
  });

  it('keeps ordinary slides beside surviving neighbours and moves orphaned runs to the end', () => {
    const a = of(1, '1');
    const b = of(2, '2');
    const c = of(3, '3');
    const d = of(4, '4');
    const notes = [lyricsSlide(2, 'x'), lyricsSlide(3, 'y')];
    const tail = lyricsSlide(4, 'z');
    const list = [title, a, ...notes, b, c, tail];
    expect(replacePassage(list, [a, b, c, d])).toEqual([
      title,
      a,
      ...notes,
      b,
      c,
      d,
      tail,
    ]);
    expect(replacePassage(list, [b, c])).toEqual([title, ...notes, b, c, tail]);
    expect(replacePassage(list, [a, d])).toEqual([title, a, ...notes, d, tail]);
    expect(replacePassage(list, [d], [b])).toEqual([
      title,
      d,
      ...notes,
      lyricsSlide(12, '2'),
      tail,
    ]);
  });

  it('keeps both ends outside the expanded passage and interleaves kept edits with orphaned slides', () => {
    const first = of(10, 'a');
    const last = of(20, 'b');
    const before = of(8, 'before');
    const after = of(22, 'after');
    const note = lyricsSlide(2, 'note');
    const closing = [lyricsSlide(3, 'end'), lyricsSlide(4, 'title')];
    const list = [title, first, note, last, ...closing];
    expect(replacePassage(list, [before, first, last, after])).toEqual([
      title,
      before,
      first,
      note,
      last,
      after,
      ...closing,
    ]);
    expect(replacePassage(list, [after], [first, last])).toEqual([
      title,
      after,
      lyricsSlide(20, 'a'),
      note,
      lyricsSlide(30, 'b'),
      ...closing,
    ]);
  });

  it('puts another passage where the verses are, after the title', () => {
    const list = [title, of(16, 'a')];
    expect(
      replacePassage(list, [of(1, 'x')]).map(entry => entry.texts['가사']),
    ).toEqual(['창세기 1장', 'x']);
    expect(
      replacePassage([title], [of(1, 'x')]).map(entry => entry.texts['가사']),
    ).toEqual(['창세기 1장', 'x']);
  });
});

describe('the 무대 next text and the hymn of a slide', () => {
  it('keeps the same slide when hiding the next text or the hymn does not change', () => {
    const slide = lyricsSlide(1, '주 하나님');
    expect(withHideNext(slide, false)).toBe(slide);
    const hidden = withHideNext(slide, true);
    expect(hidden.hideNext).toBe(true);
    expect(withHideNext(hidden, true)).toBe(hidden);
    expect(withHideNext(hidden, false)).toEqual(slide);
  });
});
