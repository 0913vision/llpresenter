import type {BibleCutsFile} from '@core/schema/bible/bibleCuts';
import type {BibleLookupPassage} from '@core/schema/bible/bibleLookup';
import type {Slide, VerseReference} from '@core/schema/slides/slide';
import {
  passageVerseKey,
  showsVerseNumbers,
  versesOfPassage,
  type CutVerse,
} from './passageSlides';
import {
  CONT_MARKER,
  type SplitLayout,
  normalizeVerse,
  splitVerseParts,
  type VerseInput,
  type VersePart,
  verseLabel,
} from '@core/bible';

/** A passage cut into parts that fit the text box of its theme. */
export interface PassageSplit {
  readonly layout: SplitLayout;
  readonly verses: readonly VerseInput[];
  readonly parts: readonly VersePart[];
  /** Whether each verse starts with its number. */
  readonly numbered: boolean;
}

/** The slides that show a verse, in order. */
export function slidesOfVerse(
  slides: readonly Slide[],
  verse: VerseReference,
): readonly Slide[] {
  return slides.filter(
    slide =>
      slide.verse !== undefined &&
      passageVerseKey(slide.verse) === passageVerseKey(verse),
  );
}

/** The text of a slide without the number of its verse. */
function withoutNumber(text: string, verse: VerseReference): string {
  const prefix = `${verseLabel(verse)} `;
  return text.startsWith(prefix) ? text.slice(prefix.length) : text;
}

/** What the slides of a verse say, without its number. */
function keptTexts(
  slides: readonly Slide[],
  verse: VerseReference,
): readonly string[] {
  return slidesOfVerse(slides, verse).map((slide, index) => {
    const text = slide.texts['본문'] ?? '';
    return index === 0 ? withoutNumber(text, verse) : text;
  });
}

/**
 * Whether the slides of a verse still say what it says, cut between words.
 * Slides that were changed by hand beyond that are only edited by hand.
 */
export function isCutOfVerse(
  slides: readonly Slide[],
  {reference, text}: VerseInput,
): boolean {
  return (
    normalizeVerse(keptTexts(slides, reference).join(' ')) ===
    normalizeVerse(text)
  );
}

/** A duplicate or a fragment of the original verse needs no confirmation. */
export function departingEdits(
  slides: readonly Slide[],
  original: readonly VerseInput[],
  next: readonly VerseInput[],
): readonly Slide[] {
  const staying = new Set(
    next.map(({reference}) => passageVerseKey(reference)),
  );
  const texts = new Map(
    original.map(({reference, text}) => [
      passageVerseKey(reference),
      normalizeVerse(text),
    ]),
  );
  return slides.filter(({verse, texts: fields}) => {
    if (verse === undefined || staying.has(passageVerseKey(verse))) {
      return false;
    }
    const body = normalizeVerse(fields['본문'] ?? '').replace(
      / ?\(계속\)$/,
      '',
    );
    const part = withoutNumber(body, verse);
    return part !== '' && !texts.get(passageVerseKey(verse))?.includes(part);
  });
}

/** Keeps the slides a verse already has, and cuts the others to fit. */
export function splitPassage(
  passage: BibleLookupPassage,
  {
    layout,
    saved,
    slides = [],
    verseNumbers,
  }: {
    readonly layout: SplitLayout;
    readonly saved?: BibleCutsFile | undefined;
    readonly slides?: readonly Slide[];
    readonly verseNumbers: boolean;
  },
): PassageSplit {
  const verses = versesOfPassage(passage);
  const numbered = verseNumbers && showsVerseNumbers(passage);
  const kept = new Map(
    verses.map(({reference}) => [
      passageVerseKey(reference),
      keptTexts(slides, reference),
    ]),
  );
  return {
    layout,
    numbered,
    verses: verses.map(({reference, text}) => {
      const texts = kept.get(passageVerseKey(reference)) ?? [];
      return {
        reference,
        text:
          texts.length === 0
            ? text
            : texts.map(part => part.trimEnd()).join(' '),
      };
    }),
    parts: verses.flatMap(verse => {
      const texts = kept.get(passageVerseKey(verse.reference)) ?? [];
      return texts.length > 0
        ? texts.map((text, index): VersePart => ({
            reference: verse.reference,
            text,
            display: text + (index < texts.length - 1 ? CONT_MARKER : ''),
            continued: index < texts.length - 1,
            part: index + 1,
            partCount: texts.length,
            manual: true,
          }))
        : splitVerseParts(verse, layout, {
            saved,
            prefix: numbered ? `${verseLabel(verse.reference)} ` : '',
          });
    }),
  };
}

/** Cuts a verse the way a split did. */
export function cutBy({parts}: Pick<PassageSplit, 'parts'>): CutVerse {
  return (text, verse) => {
    const texts = parts
      .filter(
        part => passageVerseKey(part.reference) === passageVerseKey(verse),
      )
      .map(part => part.text);
    return texts.length === 0 ? [text] : texts;
  };
}
