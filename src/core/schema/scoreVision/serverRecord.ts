import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';

const positive = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
const record = payloadObject({
  pid: v.pipe(positive, v.maxValue(0x7fffffff)),
  port: v.pipe(positive, v.maxValue(65535)),
  startedAt: positive,
});

export type ServerRecord = v.InferOutput<typeof record>;

export function parseServerRecord(value: unknown) {
  return parsePayload(record, value);
}
