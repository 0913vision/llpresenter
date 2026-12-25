import * as v from 'valibot';
import {checkPart} from '../common/fileFormat';
import {payloadObject, plainObject} from '../common/payload';
import {scoreBandRectsSchema} from './scoreBandRect';
import {SLIDE_LIMITS} from '../slides/slide';
import {nonNegativeInteger} from '../common/primitives';
import {mediaIdSchema} from '../common/ids';
import {POWERPOINT_IMPORT_LIMITS, TEXT_IMPORT_LIMITS} from './textImportLimits';

/** The most files chosen for a score import. */
export const SCORE_IMPORT_FILE_LIMIT = 50;

export function parseScoreFileCount(value: unknown) {
  return checkPart(
    v.pipe(
      v.number(),
      v.integer(),
      v.minValue(0),
      v.maxValue(SCORE_IMPORT_FILE_LIMIT),
    ),
    value,
  );
}

/** Limits of the pictures of slides: how many, and how large one is. */
export const POWERPOINT_PICTURE_LIMITS = {
  count: 200,
  bytes: 32 * 1024 * 1024,
  pixels: 64 * 1024 * 1024,
  side: 16384,
} as const;

const shape = payloadObject({
  role: v.picklist(['title', 'body', 'free']),
  lines: v.pipe(
    v.array(v.pipe(v.string(), v.maxLength(TEXT_IMPORT_LIMITS.characters))),
    v.maxLength(TEXT_IMPORT_LIMITS.lines),
  ),
  main: v.exactOptional(nonNegativeInteger),
});
const slide = payloadObject({
  number: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(1),
    v.maxValue(POWERPOINT_IMPORT_LIMITS.slides),
  ),
  shapes: v.pipe(v.array(shape), v.maxLength(TEXT_IMPORT_LIMITS.lines)),
  background: v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/)),
  textColor: v.nullable(v.pipe(nonNegativeInteger, v.maxValue(0xffffff))),
});
const source = v.pipe(
  payloadObject({
    fileName: v.string(),
    widescreen: v.boolean(),
    slides: v.pipe(
      v.array(slide),
      v.maxLength(POWERPOINT_IMPORT_LIMITS.slides),
    ),
  }),
  v.check(value => {
    let lines = 0;
    let characters = 0;
    for (const item of value.slides) {
      for (const itemShape of item.shapes) {
        lines += itemShape.lines.length;
        for (const line of itemShape.lines) characters += line.length;
      }
    }
    return (
      lines <= TEXT_IMPORT_LIMITS.lines &&
      characters <= TEXT_IMPORT_LIMITS.characters
    );
  }, 'PowerPoint text exceeds its limits'),
);
const result = v.pipe(
  plainObject,
  v.variant('ok', [
    v.object({ok: v.literal(true), value: v.nullable(source)}),
    v.object({ok: v.literal(false), message: v.string()}),
  ]),
);
const imageBytes = v.custom<Uint8Array>(
  value =>
    value instanceof Uint8Array &&
    value.byteLength > 0 &&
    value.byteLength <= POWERPOINT_PICTURE_LIMITS.bytes,
);
const encodedImage = payloadObject({
  mime: v.picklist(['image/jpeg', 'image/png']),
  bytes: imageBytes,
});
const backgroundsRequest = payloadObject({
  indices: v.pipe(
    v.array(nonNegativeInteger),
    v.minLength(1),
    v.maxLength(POWERPOINT_PICTURE_LIMITS.count),
    v.check(indices => new Set(indices).size === indices.length),
  ),
});
/**
 * Why PowerPoint could not draw: it is not installed, or it does not answer
 * (it hangs, or a dialog of the operator's waits in it).
 */
export const POWERPOINT_FAILURES = ['unavailable', 'unresponsive'] as const;
const powerPointFailure = v.picklist(POWERPOINT_FAILURES);
/** Why PowerPoint could not draw. */
export type PowerPointFailure = (typeof POWERPOINT_FAILURES)[number];

const backgroundsResult = v.union([
  v.null(),
  v.pipe(
    v.array(
      payloadObject({
        index: nonNegativeInteger,
        path: v.pipe(v.string(), v.minLength(1)),
      }),
    ),
    v.minLength(1),
    v.maxLength(POWERPOINT_PICTURE_LIMITS.count),
  ),
  // NOTE(0913vision): Why PowerPoint drew none, so the card can say what to do
  // (church Nov 25: a hung PowerPoint blocked a hymn until a reboot).
  payloadObject({failure: powerPointFailure}),
]);
/**
 * The slides of the PowerPoint file read last, by position, whose backgrounds
 * main saves as picture files; at most 200.
 */
export type PowerPointBackgroundsRequest = v.InferOutput<
  typeof backgroundsRequest
>;
/**
 * The picture file of each background asked for; why PowerPoint drew none,
 * when it is not installed or does not answer; or `null` when they could not
 * be made for another reason.
 */
export type PowerPointBackgroundsResult = v.InferOutput<
  typeof backgroundsResult
>;
/** Checks a request for slide backgrounds. */
export function parsePowerPointBackgroundsRequest(value: unknown) {
  return checkPart(backgroundsRequest, value);
}
/** Checks the answer to a request for slide backgrounds. */
export function parsePowerPointBackgroundsResult(value: unknown) {
  return checkPart(backgroundsResult, value);
}
const releaseRequest = payloadObject({
  path: v.pipe(v.string(), v.minLength(1)),
});
const imageExportProgress = payloadObject({
  done: nonNegativeInteger,
  total: nonNegativeInteger,
  readingLyrics: v.exactOptional(v.literal(true)),
  loadingModel: v.exactOptional(v.literal(true)),
  /** The background of a slide that was just exported. */
  picture: v.exactOptional(
    payloadObject({
      index: nonNegativeInteger,
      path: v.pipe(v.string(), v.minLength(1)),
    }),
  ),
});
const ownedImagesRequest = payloadObject({
  paths: v.pipe(
    v.array(v.string()),
    v.minLength(1),
    v.maxLength(POWERPOINT_PICTURE_LIMITS.count),
  ),
  /** The song the pictures are backgrounds of, or slides of their own. */
  title: v.exactOptional(v.pipe(v.string(), v.maxLength(1000))),
});
const ownedImagesResult = v.variant('ok', [
  v.object({
    ok: v.literal(true),
    value: v.pipe(
      v.array(mediaIdSchema),
      v.minLength(1),
      v.maxLength(POWERPOINT_PICTURE_LIMITS.count),
    ),
  }),
  v.object({ok: v.literal(false), message: v.string()}),
]);
/**
 * The temporary picture files to move into the media store. A `title` marks
 * them as backgrounds of the song of that name; without it they become slides
 * of their own.
 */
export type PowerPointOwnedImagesRequest = v.InferOutput<
  typeof ownedImagesRequest
>;
/**
 * The media ids of the stored pictures in the order of the request, or why they
 * were not stored.
 */
export type PowerPointOwnedImagesResult = v.InferOutput<
  typeof ownedImagesResult
>;
/** Checks a request to store picture files. */
export function parsePowerPointOwnedImagesRequest(value: unknown) {
  return checkPart(ownedImagesRequest, value);
}
/** Checks the answer to a request to store picture files. */
export function parsePowerPointOwnedImagesResult(value: unknown) {
  return checkPart(ownedImagesResult, value);
}
const scoreOcrSchema = v.pipe(
  v.object({
    bandRects: v.exactOptional(
      v.pipe(
        v.array(scoreBandRectsSchema),
        v.maxLength(POWERPOINT_PICTURE_LIMITS.count),
      ),
    ),
    pictures: v.exactOptional(
      v.pipe(
        v.array(v.nullable(v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/u)))),
        v.maxLength(POWERPOINT_PICTURE_LIMITS.count),
      ),
    ),
    readings: v.exactOptional(
      v.pipe(
        v.array(v.pipe(v.string(), v.maxLength(SLIDE_LIMITS.text))),
        v.maxLength(POWERPOINT_PICTURE_LIMITS.count),
      ),
    ),
    available: v.boolean(),
    lyrics: v.pipe(
      v.array(v.pipe(v.string(), v.maxLength(SLIDE_LIMITS.text))),
      v.maxLength(POWERPOINT_PICTURE_LIMITS.count),
    ),
  }),
  v.check(
    value =>
      value.readings === undefined ||
      (value.available && value.readings.length === value.lyrics.length),
    'Expected one reading per recognized slide',
  ),
  v.check(
    value =>
      value.bandRects === undefined ||
      (value.available && value.bandRects.length === value.lyrics.length),
    'Expected band rectangles per recognized slide',
  ),
);

export type ScoreOcrResult = v.InferOutput<typeof scoreOcrSchema>;

const imageExportResult = v.variant('ok', [
  v.object({
    ok: v.literal(true),
    value: v.nullable(
      payloadObject({
        fileName: v.string(),
        ocr: v.exactOptional(scoreOcrSchema),
        slides: v.pipe(
          v.array(
            payloadObject({path: v.string(), number: positiveSlideNumber()}),
          ),
          v.maxLength(POWERPOINT_PICTURE_LIMITS.count),
        ),
      }),
    ),
  }),
  v.object({
    ok: v.literal(false),
    message: v.string(),
    failure: v.exactOptional(powerPointFailure),
  }),
]);

function positiveSlideNumber() {
  return v.pipe(v.number(), v.integer(), v.minValue(1));
}

/**
 * The slides drawn as pictures, with the PowerPoint file's name and one picture
 * file and slide number per slide, or `null` when it was cancelled; or why it
 * failed.
 */
export type PowerPointImageExportResult = v.InferOutput<
  typeof imageExportResult
>;
/**
 * How far drawing the slides as pictures has come: `done` of `total`, with the
 * background just exported when there is one.
 */
export type PowerPointImageExportProgress = v.InferOutput<
  typeof imageExportProgress
>;
/** Checks the answer of drawing the slides as pictures. */
export function parsePowerPointImageExportResult(value: unknown) {
  return checkPart(imageExportResult, value);
}
/** Checks a progress report of drawing the slides as pictures. */
export function parsePowerPointImageExportProgress(value: unknown) {
  return checkPart(imageExportProgress, value);
}
const reading = payloadObject({
  fileName: v.pipe(v.string(), v.maxLength(260)),
});
/** The file name of the PowerPoint file that was chosen and is being read. */
export type PowerPointReading = v.InferOutput<typeof reading>;
/** Checks a notice that a PowerPoint file is being read. */
export function parsePowerPointReading(value: unknown) {
  return checkPart(reading, value);
}
/**
 * A picture file as encoded bytes (JPEG or PNG) for a preview, or `null` when
 * it is gone.
 */
export type PowerPointPreviewImage = v.InferOutput<typeof encodedImage> | null;
/** Checks a preview picture. */
export function parsePowerPointPreviewImage(value: unknown) {
  return checkPart(v.nullable(encodedImage), value);
}
/**
 * The text and backgrounds of a PowerPoint file that was read, `null` when the
 * file dialog was cancelled, or why reading failed.
 */
export type PowerPointReadResult = v.InferOutput<typeof result>;
/**
 * A PowerPoint file read: its name, whether it is widescreen, and the texts of
 * its slides by shape.
 */
export type PowerPointSource = v.InferOutput<typeof source>;
/**
 * A temporary picture file, by its path, that a window names to read or to give
 * up.
 */
export type PowerPointReleaseRequest = v.InferOutput<typeof releaseRequest>;
/** Checks the answer of reading a PowerPoint file. */
export function parsePowerPointReadResult(value: unknown) {
  return checkPart(result, value);
}
/** Checks a request that names a temporary picture file. */
export function parsePowerPointReleaseRequest(value: unknown) {
  return checkPart(releaseRequest, value);
}
/**
 * Checks a yes or no answer about a PowerPoint call, such as whether a picture
 * file was released.
 */
export function parsePowerPointReleaseResult(value: unknown) {
  return checkPart(v.boolean(), value);
}
