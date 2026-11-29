import type {ShowTile} from '@core/schema/services/showService';
import type {Slide} from '@core/schema/slides/slide';
import {AUTO_TOKENS} from '@core/schema/slides/slideContent';
import type {ThemeFile, ThemeTextElement} from '@core/schema/screens/theme';
import {contentValues, nextPhraseOf} from '@core/theme';
import {hymnAt, isTitleOf} from '@core/hymns';
import {withHymn, withNext, withText} from './edits';
import {tileContent} from './tiles';

/** The box of the text that the slide before shows, after those of a theme. */
export const NEXT_BOX = '미리 보여줄 내용';

/** Every box a slide of a theme has, in their order. */
export function boxesOf(theme: ThemeFile): readonly string[] {
  return [...theme.boxes.map(box => box.name), NEXT_BOX];
}

/** Whether a box fills itself, so that a slide rarely has a text for it. */
export function fillsItself(theme: ThemeFile, box: string): boolean {
  return (
    box === NEXT_BOX ||
    theme.boxes.find(entry => entry.name === box)?.default !== undefined
  );
}

/** The box an element shows by itself, without a literal or a fallback. */
export function boxOfTextElement(
  theme: ThemeFile,
  {content}: Pick<ThemeTextElement, 'content'>,
): string | undefined {
  if (content.length !== 1) return undefined;
  return boxesOf(theme).find(box => content[0] === `{${box}}`);
}

/** Whether the slide's text for this box can be typed over. */
export function canTypeInBox(
  theme: ThemeFile,
  box: string,
  {
    slide,
    readOnly,
    unlocked,
  }: {slide: Slide; readOnly: boolean; unlocked: boolean},
): boolean {
  return (
    !readOnly &&
    (box === NEXT_BOX || theme.boxes.some(entry => entry.name === box)) &&
    (!fillsItself(theme, box) || unlocked || ownText(slide, box) !== '')
  );
}

/**
 * Whether a box takes several lines, so Enter breaks the line in it: a box of
 * the theme set to 여러 줄, and 미리 보여줄 내용, whose filled text is the
 * next slide's lines.
 */
export function takesManyRows(theme: ThemeFile, box: string): boolean {
  return (
    box === NEXT_BOX ||
    theme.boxes.find(entry => entry.name === box)?.rows === 'many'
  );
}

const HYMN_VALUES = [AUTO_TOKENS.hymnNumber, AUTO_TOKENS.hymnTitle];

/** Whether a theme writes the hymn that its slides are the titles of. */
export function showsHymn(theme: ThemeFile): boolean {
  return theme.boxes.some(box =>
    HYMN_VALUES.some(value => box.default?.includes(`{${value}}`)),
  );
}

/** The text a slide has of its own for a box; empty for none. */
export function ownText(slide: Slide, box: string): string {
  return (box === NEXT_BOX ? slide.next : slide.texts[box]) ?? '';
}

/**
 * The slide with its own text in a box; the next-line box is stored apart from
 * the others.
 */
export function withOwnText(slide: Slide, box: string, text: string): Slide {
  return box === NEXT_BOX ? withNext(slide, text) : withText(slide, box, text);
}

/**
 * The slide with a text typed into a box. A hymn typed into the box that
 * writes the hymn's number, such as 새찬송가 7장, becomes the hymn of the
 * slide, so its title comes from the hymnal as when the number is chosen.
 */
export function withTypedText(
  theme: ThemeFile,
  slide: Slide,
  {box, text}: {readonly box: string; readonly text: string},
): Slide {
  const typed = withOwnText(slide, box, text);
  const writesNumber = theme.boxes
    .find(entry => entry.name === box)
    ?.default?.includes(`{${AUTO_TOKENS.hymnNumber}}`);
  const named = writesNumber === true ? hymnAt(text) : null;
  if (named === null) return typed;
  const {hymn, rest} = named;
  return rest === '' || isTitleOf(hymn, rest) ? withHymn(typed, hymn) : typed;
}

/** What a box shows while the slide has no text of its own for it. */
export function filledText(
  theme: ThemeFile,
  tile: ShowTile,
  box: string,
): string {
  return box === NEXT_BOX
    ? (nextPhraseOf(theme, tileContent(tile)) ?? '')
    : (contentValues(theme, {texts: {}, auto: tile.auto})(box) ?? '');
}
