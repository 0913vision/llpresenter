import {expect, it} from 'vitest';
import {parseServerRecord} from '@core/schema/scoreVision/serverRecord';

const record = {pid: 123, port: 8080, startedAt: 1700000000000};

it('accepts a server record', () => {
  expect(parseServerRecord(record)).toEqual({ok: true, value: record});
});

it.each([
  {pid: -1},
  {pid: 0},
  {pid: 2 ** 32},
  {pid: 1.5},
  {port: 65536},
  {startedAt: undefined},
])('rejects unsafe record fields %o', fields => {
  expect(parseServerRecord({...record, ...fields}).ok).toBe(false);
});
