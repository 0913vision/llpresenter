import * as v from 'valibot';
import {parsePayload} from '../common/payload';

const result = v.picklist(['done', 'failed']);
export type LibraryScanResult = v.InferOutput<typeof result>;

/** Checks the result of the startup library scan. */
export function parseLibraryScan(value: unknown) {
  return parsePayload(result, value);
}
