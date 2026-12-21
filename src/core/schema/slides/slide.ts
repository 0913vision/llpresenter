import * as v from 'valibot';
import type {ReadonlyKnown} from '../common/fileFormat';
import {
  BIBLE_LOOKUP_LIMITS,
  hasOrderedVerseRange,
  joinedVerseEndSchema,
} from '../bible/bibleLookup';
import {scoreBandRectsSchema} from '../songs/scoreBandRect';
import {hymnSchema} from '../songs/hymn';
import {
  screenIdSchema,
  slideIdSchema,
  themeElementIdSchema,
  themeIdSchema,
  translationIdSchema,
} from '../common/ids';
import {LIVE_STATE_LIMITS, liveTextSchema} from '../live/liveLimits';
import {
  jsonObject,
  jsonRecord,
  hexColor,
  listWithUniqueIds,
  nonBlankText,
  positiveInteger,
} from '../common/primitives';
import {
  slideBackgroundSchema,
  themeBoxNameSchema,
  themeFrameSchema,
  THEME_FILE_LIMITS,
} from '../screens/theme';
import {SCREEN_KIND_ORDER} from '../screens/screens';
import {slideHotKeySchema} from './slideHotKey';
import {slideTransitionSchema} from './slideTransition';

/**
 * The most slides a list holds, the most characters of a slide text, and the
 * most characters of a slide label or note.
 */
export const SLIDE_LIMITS = {
  slides: 10_000,
  text: LIVE_STATE_LIMITS.textCharacters,
  label: 64,
  notes: 4000,
  elementFrames: 160,
} as const;

/** Private, multiline cues for the operator. */
export const slideNotesSchema = v.pipe(
  v.string(),
  v.maxLength(SLIDE_LIMITS.notes),
);

/** The 이름표 of a slide. */
export const slideLabelSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1),
  v.maxLength(SLIDE_LIMITS.label),
);

/** The texts of a slide, by the name of the text box they are in. */
export const slideTextsSchema = v.pipe(
  jsonRecord(
    v.pipe(nonBlankText, v.maxLength(THEME_FILE_LIMITS.name)),
    liveTextSchema,
  ),
  v.maxEntries(THEME_FILE_LIMITS.boxes * 4),
);

const slideBoxOverrideSchema = jsonObject({
  frame: v.exactOptional(themeFrameSchema),
  bold: v.exactOptional(v.boolean()),
  color: v.exactOptional(hexColor),
  size: v.exactOptional(
    v.pipe(
      v.number(),
      v.finite(),
      v.minValue(THEME_FILE_LIMITS.fontSize.min),
      v.maxValue(THEME_FILE_LIMITS.fontSize.max),
    ),
  ),
  align: v.exactOptional(v.picklist(['left', 'center', 'right'])),
});

/** Local changes to a theme's named text boxes. */
export const slideBoxOverridesSchema = v.pipe(
  jsonRecord(themeBoxNameSchema, slideBoxOverrideSchema),
  v.maxEntries(THEME_FILE_LIMITS.boxes),
);

const screenKind = v.picklist(SCREEN_KIND_ORDER);
const FRAME_KEY_MAX_LENGTH = 110;
const slideFrameKeySchema = v.pipe(
  v.string(),
  v.maxLength(FRAME_KEY_MAX_LENGTH),
  v.check(value => {
    const [theme, screen, element, extra] = value.split(':', 4);
    return (
      extra === undefined &&
      v.is(themeIdSchema, theme) &&
      (v.is(screenKind, screen) || v.is(screenIdSchema, screen)) &&
      v.is(themeElementIdSchema, element)
    );
  }, 'Expected a theme, layout source, and element ID'),
);

/** Local positions indexed by the theme, layout source, and element ID. */
export const slideElementFramesSchema = v.pipe(
  jsonRecord(slideFrameKeySchema, themeFrameSchema),
  v.maxEntries(SLIDE_LIMITS.elementFrames),
);

/** The edited properties of one named text box. */
export type SlideBoxOverride = ReadonlyKnown<
  v.InferOutput<typeof slideBoxOverrideSchema>
>;

/** The verse a text was taken from. */
export const bibleVerseReferenceSchema = v.pipe(
  jsonObject({
    translation: v.pipe(
      translationIdSchema,
      v.maxLength(BIBLE_LOOKUP_LIMITS.translationId),
    ),
    book: v.pipe(positiveInteger, v.maxValue(BIBLE_LOOKUP_LIMITS.books)),
    chapter: v.pipe(positiveInteger, v.maxValue(BIBLE_LOOKUP_LIMITS.chapters)),
    verse: v.pipe(positiveInteger, v.maxValue(BIBLE_LOOKUP_LIMITS.verses)),
    endVerse: v.exactOptional(joinedVerseEndSchema),
  }),
  v.forward(
    v.check(
      value => hasOrderedVerseRange(value),
      'Expected endVerse after verse',
    ),
    ['endVerse'],
  ),
);

/**
 * One slide of anything that has slides. It names the theme that draws it and
 * holds the text and any local edits to that theme's boxes.
 */
export const slideSchema = jsonObject({
  id: slideIdSchema,
  theme: themeIdSchema,
  texts: slideTextsSchema,
  notes: v.exactOptional(slideNotesSchema),
  boxOverrides: v.exactOptional(slideBoxOverridesSchema),
  elementFrames: v.exactOptional(slideElementFramesSchema),
  /** What the slide before shows as its next text; the theme's when absent. */
  next: v.exactOptional(liveTextSchema),
  /** Whether it shows nothing of the next slide; the theme's rule when absent. */
  hideNext: v.exactOptional(v.boolean()),
  label: v.exactOptional(slideLabelSchema),
  /** What is behind the texts; the theme's own when absent. */
  background: v.exactOptional(slideBackgroundSchema),
  transition: v.exactOptional(slideTransitionSchema),
  hotKey: v.exactOptional(slideHotKeySchema),
  verse: v.exactOptional(bibleVerseReferenceSchema),
  /** The hymn that the slide is the title of. */
  hymn: v.exactOptional(hymnSchema),
  /** The text goes on on the next slide. */
  continued: v.exactOptional(v.literal(true)),
  /** Fingerprint of the original score pictures, in drawing order. */
  scorePicture: v.exactOptional(v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/u))),
  /** Original lyric band rectangles, in lyric line order. */
  scoreBandRects: v.exactOptional(scoreBandRectsSchema),
  /** Independent OCR text and the operator verification flag. */
  scoreReading: v.exactOptional(
    jsonObject({
      text: liveTextSchema,
      checked: v.boolean(),
    }),
  ),
});

/**
 * The slides of a song, a service item, or a message: ids are unique, no hot
 * key is used twice, and there are at most `SLIDE_LIMITS.slides`.
 */
export const slidesSchema = v.pipe(
  listWithUniqueIds(slideSchema),
  v.maxLength(SLIDE_LIMITS.slides),
  v.check(slides => {
    const keys = slides.flatMap(slide => slide.hotKey ?? []);
    return new Set(keys).size === keys.length;
  }, 'Another slide already uses this hot key'),
);

/** One slide as it is stored in the `slides` list of its file. */
export type Slide = ReadonlyKnown<v.InferOutput<typeof slideSchema>>;
/** The texts of a slide by the name of their text box. */
export type SlideTexts = Slide['texts'];
/** The Bible verse a slide text was taken from. */
export type VerseReference = ReadonlyKnown<
  v.InferOutput<typeof bibleVerseReferenceSchema>
>;
