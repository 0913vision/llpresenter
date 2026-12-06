import * as v from 'valibot';
import {slideNotesSchema} from '../slides/slide';
import {parsePayload, payloadObject} from '../common/payload';

const notesSnapshotSchema = payloadObject({
  current: v.nullable(slideNotesSchema),
});

/** The live note displayed by the separate draft window. */
export type NotesSnapshot = Readonly<v.InferOutput<typeof notesSnapshotSchema>>;

/** Checks the note passed between the control and draft windows. */
export function parseNotesSnapshot(value: unknown) {
  return parsePayload(notesSnapshotSchema, value);
}
