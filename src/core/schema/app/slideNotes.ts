import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';

/** The current and next notes shown to the operator. */
export interface NotesSnapshot {
  readonly current: string | null;
  readonly next: string | null;
}

export const EMPTY_SLIDE_NOTES: NotesSnapshot = {current: null, next: null};

/** Checks whether the notes window is detached. */
export function parseNotesDetached(value: unknown) {
  return parsePayload(v.boolean(), value);
}

const MAX_COORDINATE = 100_000;
const position = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(-MAX_COORDINATE),
  v.maxValue(MAX_COORDINATE),
);
const length = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(1),
  v.maxValue(MAX_COORDINATE),
);

const pointSchema = payloadObject({x: position, y: position});
const tearOffSchema = payloadObject({
  offset: pointSchema,
  threshold: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(0),
    v.maxValue(Number.MAX_SAFE_INTEGER),
  ),
});

export function parseNotesTearOff(value: unknown) {
  return parsePayload(tearOffSchema, value);
}

const zoneSchema = v.nullable(
  payloadObject({
    x: position,
    y: position,
    width: length,
    height: length,
  }),
);
const dragSchema = payloadObject({
  phase: v.picklist(['start', 'move', 'drop', 'cancel']),
  point: pointSchema,
});

export type NotesPoint = Readonly<v.InferOutput<typeof pointSchema>>;
export type NotesZone = Readonly<NonNullable<v.InferOutput<typeof zoneSchema>>>;
export type NotesDrag = Readonly<v.InferOutput<typeof dragSchema>>;

export function parseNotesPoint(value: unknown) {
  return parsePayload(pointSchema, value);
}

export function parseNotesZone(value: unknown) {
  return parsePayload(zoneSchema, value);
}

export function parseNotesDrag(value: unknown) {
  return parsePayload(dragSchema, value);
}
