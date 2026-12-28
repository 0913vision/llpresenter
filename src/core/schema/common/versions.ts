import * as v from 'valibot';
import {payloadObject} from './payload';
export const VERSION_LIMIT = 200;
export const versionKey = v.pipe(
  v.string(),
  v.regex(
    /^(?:\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z\.json|\d{4}-\d\d-\d\d_\d{6})$/,
  ),
);
export function versionSummary(max: number) {
  return payloadObject({
    key: versionKey,
    time: v.pipe(v.number(), v.safeInteger()),
    backup: v.boolean(),
    count: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(max)),
  });
}
export type VersionSummary = v.InferOutput<ReturnType<typeof versionSummary>>;
