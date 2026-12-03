import * as v from 'valibot';
import {IO_FAILURE_KINDS} from '@core/common/ioFailure';
import {parsePayload, payloadObject, plainObject} from '../common/payload';
import {screenIdSchema} from '../common/ids';
import {LIVE_STATE_LIMITS} from '../live/liveLimits';

/** One update operation and one visible result, with bounded IPC strings. */
export const UPDATE_LIMITS = {version: 64, reason: 240, percent: 100} as const;

const updateFailureKind = v.picklist([
  ...IO_FAILURE_KINDS,
  'network',
  'release-unavailable',
  'verification-failed',
]);

/** Confirmed reasons for an update operation to fail. */
export type UpdateFailureKind = v.InferOutput<typeof updateFailureKind>;

const revision = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(0),
  v.maxValue(Number.MAX_SAFE_INTEGER),
);
const version = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(UPDATE_LIMITS.version),
  v.regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u),
);
const status = v.pipe(
  plainObject,
  v.variant('kind', [
    v.object({kind: v.literal('idle')}),
    v.object({kind: v.literal('unsupported')}),
    v.object({kind: v.literal('checking')}),
    v.object({kind: v.literal('available'), version}),
    v.object({
      kind: v.literal('downloading'),
      version,
      percent: v.pipe(
        v.number(),
        v.integer(),
        v.minValue(0),
        v.maxValue(UPDATE_LIMITS.percent),
      ),
    }),
    v.object({kind: v.literal('downloaded'), version}),
    v.object({kind: v.literal('installing'), version}),
    v.object({kind: v.literal('restarting'), version}),
    v.object({kind: v.literal('latest'), version}),
    v.object({
      kind: v.literal('error'),
      version: v.exactOptional(version),
      stage: v.exactOptional(v.picklist(['check', 'download', 'install'])),
      reasonKind: v.exactOptional(updateFailureKind),
      reason: v.pipe(
        v.string(),
        v.minLength(1),
        v.maxLength(UPDATE_LIMITS.reason),
      ),
    }),
  ]),
);
const snapshot = payloadObject({
  revision,
  status,
  visible: v.boolean(),
  outputsOn: v.boolean(),
  busy: v.boolean(),
  notice: v.exactOptional(v.boolean()),
});
const action = payloadObject({
  revision,
  action: v.picklist(['download', 'install', 'later', 'dismiss', 'retry']),
});
const restart = payloadObject({
  version,
  screens: v.pipe(
    v.array(screenIdSchema),
    v.maxLength(LIVE_STATE_LIMITS.outputs),
  ),
});

/**
 * Where the update stands: its kind, with the version, the download percent, or
 * the failure when the kind has them.
 */
export type UpdateStatus = Readonly<v.InferOutput<typeof status>>;
/**
 * The update status with its revision and the flags the window needs: `visible`
 * for whether the notice shows, `outputsOn` for whether an output is on, and
 * `busy` while a step runs.
 */
export type UpdateSnapshot = Readonly<v.InferOutput<typeof snapshot>>;
/**
 * A button the user pressed, tied to the revision of the snapshot it was
 * pressed on.
 */
export type UpdateAction = Readonly<v.InferOutput<typeof action>>;

/** Checks an update snapshot. */
export function parseUpdateSnapshot(value: unknown) {
  return parsePayload(snapshot, value);
}

/** Checks an update action. */
export function parseUpdateAction(value: unknown) {
  return parsePayload(action, value);
}

/** Checks the only release metadata the app exposes to its windows. */
export function parseUpdateVersion(value: unknown) {
  return parsePayload(version, value);
}

/** Checks the version and the screens that main restarts with. */
export function parseUpdateRestart(value: unknown) {
  return parsePayload(restart, value);
}
