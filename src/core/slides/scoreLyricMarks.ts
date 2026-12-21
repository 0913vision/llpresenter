import {SLIDE_LIMITS, type Slide} from '@core/schema/slides/slide';
import {withText} from './edits';

/** A nonmatching syllable and the OCR replacement at its text offset. */
export interface LyricMark {
  readonly index: number;
  readonly other: string;
  /** Offset within the corresponding OCR line, including spaces. */
  readonly readingIndex: number;
}

function syllables(text: string) {
  return [...text.matchAll(/[가-힣]/gu)].map(match => ({
    text: match[0],
    index: match.index,
  }));
}

/** Aligns Hangul syllables without spacing or punctuation. */
export function alignLyricLine(text: string, reading: string): LyricMark[] {
  const own = syllables(text);
  const other = syllables(reading);
  if (
    own.length === other.length &&
    own.every((syllable, index) => syllable.text === other[index]?.text)
  ) {
    return [];
  }
  const width = other.length + 1;
  const distance = new Uint16Array((own.length + 1) * width);
  const get = (i: number, j: number) => distance[i * width + j] ?? 0;
  for (let i = 0; i <= own.length; i++) {
    for (let j = 0; j <= other.length; j++) {
      distance[i * width + j] =
        i === 0 || j === 0
          ? i + j
          : Math.min(
              get(i - 1, j) + 1,
              get(i, j - 1) + 1,
              get(i - 1, j - 1) +
                Number(own[i - 1]?.text !== other[j - 1]?.text),
            );
    }
  }
  const marks: LyricMark[] = [];
  let i = own.length;
  let j = other.length;
  while (i > 0 || j > 0) {
    const a = own[i - 1];
    const b = other[j - 1];
    if (a && b && get(i, j) === get(i - 1, j - 1) + Number(a.text !== b.text)) {
      if (a.text !== b.text) {
        marks.push({index: a.index, other: b.text, readingIndex: b.index});
      }
      i--;
      j--;
    } else if (a && get(i, j) === get(i - 1, j) + 1) {
      marks.push({
        index: a.index,
        other: '',
        readingIndex: other[j]?.index ?? reading.length,
      });
      i--;
    } else {
      j--;
    }
  }
  return marks.reverse();
}

/** Current marks disappear after a matching correction or slide check. */
export function scoreLyricMarks(slide: Slide): LyricMark[] {
  const reading = slide.scoreReading;
  if (!reading || reading.checked) return [];
  const lines = reading.text.split('\n');
  let offset = 0;
  return (slide.texts['가사'] ?? '').split('\n').flatMap((line, index) => {
    const marks = alignLyricLine(line, lines[index] ?? '').map(mark => ({
      ...mark,
      index: mark.index + offset,
    }));
    offset += line.length + 1;
    return marks;
  });
}

/** Settles a current mark by keeping the lyric or accepting the OCR syllable. */
export function settleScoreLyricMark(
  slide: Slide,
  index: number,
  choice: 'keep' | 'replace',
): Slide {
  const mark = scoreLyricMarks(slide).find(entry => entry.index === index);
  const reading = slide.scoreReading;
  const text = slide.texts['가사'] ?? '';
  const syllable = text[index];
  if (!mark || !reading || syllable === undefined) return slide;
  if (choice === 'replace') {
    return withText(
      slide,
      '가사',
      text.slice(0, index) + mark.other + text.slice(index + 1),
    );
  }
  const line = text.slice(0, index).split('\n').length - 1;
  const lines = reading.text.split('\n');
  while (lines.length <= line) lines.push('');
  const before = lines[line] ?? '';
  lines[line] =
    before.slice(0, mark.readingIndex) +
    syllable +
    before.slice(mark.readingIndex + mark.other.length);
  const updated = lines.join('\n');
  return updated.length > SLIDE_LIMITS.text
    ? slide
    : {...slide, scoreReading: {...reading, text: updated}};
}

function pictureOf(slide: Slide): string | undefined {
  return (
    slide.scorePicture ??
    (slide.background?.kind === 'media' ? slide.background.media : undefined)
  );
}

/** Applies one lyric edit to matching copies in the same score. */
export function propagateScoreLyrics(
  before: readonly Slide[],
  after: readonly Slide[],
): readonly Slide[] {
  const originals = new Map(before.map(slide => [slide.id, slide]));
  const changed = after.flatMap(slide => {
    const old = originals.get(slide.id);
    if (!old || old.texts['가사'] === slide.texts['가사']) return [];
    const picture = pictureOf(old);
    return picture === undefined
      ? []
      : [{old, picture, text: slide.texts['가사'] ?? ''}];
  });
  if (changed.length === 0) return after;
  return after.map(slide => {
    const old = originals.get(slide.id);
    if (!old || old.texts['가사'] !== slide.texts['가사']) return slide;
    const picture = pictureOf(old);
    const source = changed.find(
      entry =>
        entry.picture === picture &&
        entry.old.texts['가사'] === old.texts['가사'],
    );
    return source ? withText(slide, '가사', source.text) : slide;
  });
}
