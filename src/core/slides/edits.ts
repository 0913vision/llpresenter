import type {SlideId, ThemeId} from '@core/schema/common/ids';
import type {Slide, VerseReference} from '@core/schema/slides/slide';
import type {SlideBackground} from '@core/schema/screens/theme';
import type {SlideTransition} from '@core/schema/slides/slideTransition';
import {sameJson} from '@core/common/sameJson';
import {copySlide} from './make';
import {verseKey} from './passageSlides';

type Ids = ReadonlySet<string>;

/** Changes the slides with these ids and keeps every other one as it is. */
export function changeSlides(
  slides: readonly Slide[],
  ids: Ids,
  change: (slide: Slide) => Slide,
): readonly Slide[] {
  const next = slides.map(slide => (ids.has(slide.id) ? change(slide) : slide));
  return next.every((slide, index) => slide === slides[index]) ? slides : next;
}

/** The slide with a text in a box; an empty one takes the box's default. */
export function withText(slide: Slide, box: string, text: string): Slide {
  const {[box]: before, ...others} = slide.texts;
  if ((before ?? '') === text) return slide;
  // NOTE(0913vision): The (계속) of a part stays when its text changes: it is
  // a checkbox of its own in 슬라이드 속성.
  return {...slide, texts: text === '' ? others : {...others, [box]: text}};
}

/** The slide with a text of its own for the slide before; empty for none. */
export function withNext(slide: Slide, text: string): Slide {
  const {next, ...kept} = slide;
  if ((next ?? '') === text) return slide;
  return text === '' ? kept : {...kept, next: text};
}

/**
 * The slide with this label text, or without one when it is blank. The same
 * slide when nothing changes.
 */
export function withLabel(slide: Slide, label: string | undefined): Slide {
  const value = label?.trim() ?? '';
  if ((slide.label ?? '') === value) return slide;
  const {label: _label, ...kept} = slide;
  return value === '' ? kept : {...kept, label: value};
}

/** The slide with this theme. */
export function withTheme(slide: Slide, theme: ThemeId): Slide {
  return slide.theme === theme ? slide : {...slide, theme};
}

/**
 * The slide with a background of its own, or the theme's when absent. The
 * same slide when nothing changes.
 */
export function withBackground(
  slide: Slide,
  background: SlideBackground | undefined,
): Slide {
  if (sameJson(slide.background, background)) return slide;
  const {background: _background, ...kept} = slide;
  return background === undefined ? kept : {...kept, background};
}

/**
 * The slide with its own transition, or without one when undefined. The same
 * slide when nothing changes.
 */
export function withTransition(
  slide: Slide,
  transition: SlideTransition | undefined,
): Slide {
  if (sameJson(slide.transition, transition)) return slide;
  const {transition: _transition, ...kept} = slide;
  return transition === undefined ? kept : {...kept, transition};
}

/** The slides with `added` put in before position `at`. */
export function insertSlides(
  slides: readonly Slide[],
  at: number,
  added: readonly Slide[],
): readonly Slide[] {
  return [...slides.slice(0, at), ...added, ...slides.slice(at)];
}

/** New slides after a copied or cut selection, with identities of their own. */
export function pasteSlides(
  slides: readonly Slide[],
  at: number,
  copied: readonly Slide[],
): {readonly slides: readonly Slide[]; readonly added: readonly Slide[]} {
  const added = copied.map(copySlide);
  return {slides: insertSlides(slides, at, added), added};
}

/** The slides without those with the given ids. */
export function removeSlides(
  slides: readonly Slide[],
  ids: Ids,
): readonly Slide[] {
  return slides.filter(slide => !ids.has(slide.id));
}

/** Puts the slides with these ids together at a gap of the list. */
export function moveSlides(
  slides: readonly Slide[],
  ids: Ids,
  gap: number,
): readonly Slide[] {
  const rest = (part: readonly Slide[]) =>
    part.filter(slide => !ids.has(slide.id));
  return [
    ...rest(slides.slice(0, gap)),
    ...slides.filter(slide => ids.has(slide.id)),
    ...rest(slides.slice(gap)),
  ];
}

/** Puts new slides where the slides of a verse are. */
export function replaceVerse(
  slides: readonly Slide[],
  verse: VerseReference,
  replacement: readonly Slide[],
): readonly Slide[] {
  const at = slides.findIndex(slide => isOfVerse(slide, verse));
  if (at < 0) return slides;
  const rest = slides.filter(slide => !isOfVerse(slide, verse));
  return insertSlides(rest, at, replacement);
}

/** Anchor each run of ordinary slides to its nearest surviving neighbour. */
export function replacePassage(
  slides: readonly Slide[],
  passage: readonly Slide[],
  keep: readonly Slide[] = [],
): readonly Slide[] {
  if (!slides.some(slide => slide.verse !== undefined)) {
    return insertSlides(slides, Math.min(1, slides.length), passage);
  }
  const positions = new Map<Slide['id'], number>();
  passage.forEach((slide, index) => positions.set(slide.id, index));
  const gaps = new Map<number, Slide[]>();
  const retained = new Set(keep.map(slide => slide.id));
  const trailing: Slide[] = [];
  gaps.set(passage.length, trailing);

  let left: Slide | undefined;
  let start = 0;
  for (const [index, right] of slides.entries()) {
    if (right.verse === undefined) continue;
    const after = left === undefined ? undefined : positions.get(left.id);
    const before = positions.get(right.id);
    const gap =
      left === undefined
        ? 0
        : after !== undefined
          ? after + 1
          : (before ?? passage.length);
    const group = gaps.get(gap) ?? [];
    group.push(...slides.slice(start, index));
    gaps.set(gap, group);
    if (retained.has(right.id)) {
      const {verse: _verse, ...ordinary} = right;
      trailing.push(ordinary);
    }
    start = index + 1;
    left = right;
  }
  const result: Slide[] = [];
  passage.forEach((slide, index) => {
    result.push(...(gaps.get(index) ?? []), slide);
  });
  result.push(...trailing, ...slides.slice(start));
  return result;
}

/** Whether the slide shows this verse. */
export function isOfVerse(slide: Slide, verse: VerseReference): boolean {
  return slide.verse !== undefined && sameVerse(slide.verse, verse);
}

/** Whether two references are the same verse of the same translation. */
export function sameVerse(a: VerseReference, b: VerseReference): boolean {
  return a.translation === b.translation && verseKey(a) === verseKey(b);
}

/** The slide with a hot key, which no other slide of the list keeps. */
export function assignHotKey(
  slides: readonly Slide[],
  id: SlideId,
  hotKey: string | undefined,
): readonly Slide[] {
  return slides.map(slide => {
    const {hotKey: own, ...kept} = slide;
    if (slide.id === id) return hotKey === undefined ? kept : {...kept, hotKey};
    return own !== undefined && own === hotKey ? kept : slide;
  });
}

/** The texts of slides as plain text, one blank row between slides. */
export function slidesText(slides: readonly Slide[]): string {
  return slides
    .map(slide => Object.values(slide.texts).join('\n'))
    .join('\n\n');
}
