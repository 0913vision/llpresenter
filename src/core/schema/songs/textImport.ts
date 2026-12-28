import * as v from 'valibot';
import type {Result} from '@core/common/result';
import {TEXT_IMPORT_LIMITS} from './textImportLimits';
import {mediaIdSchema} from '../common/ids';
import {checkPart, type ReadonlyKnown} from '../common/fileFormat';
import {payloadObject, plainObject, type PayloadError} from '../common/payload';
import {
  textImportEncodingSchema,
  textImportFirstLineSchema,
  textImportLabelsSchema,
  textImportSplitSchema,
} from '../app/preferences';
import {
  jsonObject,
  nonBlankText,
  nonNegativeInteger,
  positiveInteger,
} from '../common/primitives';

/** A section index belongs to an import draft; a saved song has groups instead. */
const importSlideSchema = jsonObject({
  label: v.exactOptional(v.string()),
  lines: v.array(v.string()),
  titleSlide: v.exactOptional(v.literal(true)),
  titleLineCount: v.exactOptional(v.pipe(positiveInteger, v.maxValue(1000))),
  picture: v.exactOptional(mediaIdSchema),
  /** Its background is bright, so the texts on it are black. */
  light: v.exactOptional(v.literal(true)),
  section: v.exactOptional(nonNegativeInteger),
});

/** One slide of an import, with its texts in rows. */
export type ImportSlide = ReadonlyKnown<
  v.InferOutput<typeof importSlideSchema>
>;

const readRequestSchema = payloadObject({
  source: v.picklist(['file', 'clipboard']),
  encoding: textImportEncodingSchema,
  /** Reads the file chosen last again, with this encoding, without asking. */
  again: v.exactOptional(v.boolean()),
});

const textImportSourceSchema = v.pipe(
  plainObject,
  v.variant('source', [
    v.object({
      source: v.literal('file'),
      fileName: nonBlankText,
      text: v.string(),
    }),
    v.object({
      source: v.literal('clipboard'),
      fileName: v.null(),
      text: v.string(),
    }),
  ]),
);

const textImportOptionsSchema = v.pipe(
  payloadObject({
    split: textImportSplitSchema,
    symbol: v.exactOptional(nonBlankText),
    unitsPerSlide: positiveInteger,
    labels: textImportLabelsSchema,
    labelNames: v.exactOptional(
      v.pipe(
        v.array(v.pipe(nonBlankText, v.maxLength(TEXT_IMPORT_LIMITS.label))),
        v.maxLength(TEXT_IMPORT_LIMITS.lines),
      ),
    ),
    firstLine: textImportFirstLineSchema,
  }),
  v.forward(
    v.check(
      ({split, symbol}) => split !== 'symbol' || symbol !== undefined,
      'A symbol split needs a nonblank symbol',
    ),
    ['symbol'],
  ),
);

const previewRequestSchema = payloadObject({
  source: textImportSourceSchema,
  options: textImportOptionsSchema,
});

const draftSchema = payloadObject({
  title: v.string(),
  preserveSlides: v.exactOptional(v.boolean()),
  background: v.exactOptional(mediaIdSchema),
  slides: v.pipe(v.array(importSlideSchema), v.minLength(1)),
});

const failureSchema = payloadObject({
  reason: v.picklist(['read-failed', 'decode-failed', 'empty', 'invalid']),
  message: v.string(),
});

function resultSchema<TValue extends v.GenericSchema>(value: TValue) {
  return v.pipe(
    plainObject,
    v.variant('ok', [
      v.object({ok: v.literal(true), value}),
      v.object({ok: v.literal(false), error: failureSchema}),
    ]),
  );
}

const readResultSchema = resultSchema(v.nullable(textImportSourceSchema));
const previewResultSchema = resultSchema(draftSchema);

/** Main opens one file dialog or reads the clipboard; no renderer file path. */
export type TextImportReadRequest = Readonly<
  v.InferOutput<typeof readRequestSchema>
>;

/** Decoded input is retained by the dialog while split options change. */
export type TextImportSource = Readonly<
  v.InferOutput<typeof textImportSourceSchema>
>;
/**
 * How the text is split into slides: the split rule, its symbol, the units per
 * slide, the labels, and what the first line is.
 */
export type TextImportOptions = ReadonlyKnown<
  v.InferOutput<typeof textImportOptionsSchema>
>;
/** The text read, with the options to split it by. */
export type TextImportPreviewRequest = ReadonlyKnown<
  v.InferOutput<typeof previewRequestSchema>
>;

/** An unsaved draft has no song id, and its title may still be empty. */
export type TextImportDraft = ReadonlyKnown<v.InferOutput<typeof draftSchema>>;
/** Why a text import failed (`reason`), with a message. */
export type TextImportFailure = Readonly<v.InferOutput<typeof failureSchema>>;

/** A null success is a cancelled file dialog, not a failure or an empty draft. */
export type TextImportReadResult = Result<
  TextImportSource | null,
  TextImportFailure
>;
/** The draft that the options make of the text, or why it cannot be made. */
export type TextImportPreviewResult = Result<
  TextImportDraft,
  TextImportFailure
>;

/** The answer to a call that fails its check. */
export function refuseInvalidTextImport({field, message}: PayloadError): {
  readonly ok: false;
  readonly error: TextImportFailure;
} {
  return {
    ok: false,
    error: {reason: 'invalid', message: `${field}: ${message}`},
  };
}

/** Checks a request to read text from a file or the clipboard. */
export function parseTextImportReadRequest(value: unknown) {
  return checkPart(readRequestSchema, value);
}

/** Checks the source name reported when the read starts. */
export function parseTextImportReading(value: unknown) {
  return checkPart(v.nullable(nonBlankText), value);
}

/** Checks whether the clipboard holds text to import. */
export function parseTextImportClipboardAvailable(value: unknown) {
  return checkPart(v.boolean(), value);
}

/** Checks a request to preview a text split. */
export function parseTextImportPreviewRequest(value: unknown) {
  return checkPart(previewRequestSchema, value);
}

/** Checks the answer to a request to read text. */
export function parseTextImportReadResult(value: unknown) {
  return checkPart(readResultSchema, value);
}

/** Checks the answer to a request to preview a text split. */
export function parseTextImportPreviewResult(value: unknown) {
  return checkPart(previewResultSchema, value);
}
