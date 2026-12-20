import * as v from 'valibot';
import {
  layerKinds,
  liveSlideOrigins,
  type ClearTarget,
  type MediaChoice,
  type MessageLayer,
  type SlideLayer,
  type LiveSlideMove,
} from './live';
import type {Result} from '@core/common/result';
import {
  propIdSchema,
  screenIdSchema,
  timerIdSchema,
  type PropId,
  type TimerId,
} from '../common/ids';
import {layerSchemas, mediaChoiceSchema} from './liveState';
import {
  audioSourceSchema,
  liveActionOptions,
  type AudioSource,
  type LiveAction,
} from './liveActions';
import {
  screenCommandOptions,
  type ScreenCommand,
} from '../screens/screenCommands';
import {messageExpirySchema, type MessageExpiry} from './overlayState';
import {overlayClearSchema, type OverlayClear} from './overlayClear';
import {clearFadeSchema, type ClearFade} from './clearFade';
import {checkPart} from '../common/fileFormat';
import {
  parsePayload,
  payloadObject,
  plainObject,
  type PayloadError,
} from '../common/payload';

/**
 * A request to change the live state. Windows never change the state
 * directly; they send commands, and the main process applies them in order.
 */
export type SingleLiveCommand =
  | LiveAction
  | ScreenCommand
  | MessageExpiry
  | OverlayClear
  | {
      readonly type: 'slide.show';
      readonly slide: SlideLayer;
      readonly origin?: LiveSlideMove['origin'];
    }
  /** The live slide was edited; what it shows changes, its output does not. */
  | {readonly type: 'slide.update'; readonly slide: SlideLayer}
  | {readonly type: 'media.show'; readonly media: MediaChoice}
  | {readonly type: 'media.play'}
  | {readonly type: 'media.pause'}
  | {readonly type: 'media.restart'}
  | {readonly type: 'media.seek'; readonly seconds: number}
  | {readonly type: 'media.properties.refresh'}
  | {readonly type: 'message.show'; readonly message: MessageLayer}
  | {
      readonly type: 'layer.clear';
      readonly target: ClearTarget;
      readonly transition?: ClearFade;
    }
  | {readonly type: 'layer.clear.toggle'; readonly target: ClearTarget}
  | {readonly type: 'clear.undo'}
  | {readonly type: 'item.restore'}
  /**
   * 대기 화면: stops the live item, or brings back the one it stopped, from
   * where main has it, so quick presses each count.
   */
  | {readonly type: 'item.toggle'}
  | {readonly type: 'black.toggle'}
  | {
      readonly type: 'output.set';
      readonly screenId: string;
      readonly on: boolean;
    }
  /**
   * Turns a screen's output the other way from where main has it, so quick
   * presses each count even before the screens hear the one before.
   */
  | {readonly type: 'output.toggle'; readonly screenId: string}
  /** A 그래픽 button: on or off, the other way from where main has it. */
  | {readonly type: 'prop.toggle'; readonly propId: PropId}
  /**
   * A 타이머 button: a running 타이머 pauses or resets, as `off` says; a
   * stopped one starts. From where main has it, so quick presses each count.
   */
  | {
      readonly type: 'timer.toggle';
      readonly timerId: TimerId;
      readonly off: 'pause' | 'reset';
    }
  /**
   * 재생 / 일시 정지: playing audio pauses, paused audio plays on, and with
   * nothing playing `source` starts, all from where main has it.
   */
  | {readonly type: 'audio.toggle'; readonly source?: AudioSource};

const liveInputSchema = v.picklist(['key', 'click', 'remote']);

/** The operator input known when sending a live transaction. */
export type LiveInput = v.InferOutput<typeof liveInputSchema>;

/** A bounded, flat transaction. Nested batches are not supported. */
export interface LiveBatch {
  readonly type: 'live.batch';
  readonly commands: readonly SingleLiveCommand[];
}

/** One live command, or a batch of them that main applies as one change. */
export type LiveCommand = (SingleLiveCommand | LiveBatch) & {
  readonly input?: LiveInput;
};

/** The `type` of any live command. */
export type LiveCommandType = LiveCommand['type'];

/** The most commands one batch can carry. */
export const MAX_LIVE_BATCH_COMMANDS = 256;

const singleCommandOptions = [
  ...liveActionOptions,
  ...screenCommandOptions,
  messageExpirySchema,
  overlayClearSchema,
  v.object({
    type: v.literal('slide.show'),
    slide: layerSchemas.slide,
    origin: v.exactOptional(v.picklist(liveSlideOrigins)),
  }),
  v.object({type: v.literal('slide.update'), slide: layerSchemas.slide}),
  v.object({type: v.literal('media.show'), media: mediaChoiceSchema}),
  v.object({type: v.literal('media.play')}),
  v.object({type: v.literal('media.pause')}),
  v.object({type: v.literal('media.restart')}),
  v.object({
    type: v.literal('media.seek'),
    seconds: v.pipe(
      v.number(),
      v.finite(),
      v.minValue(0),
      v.maxValue(Number.MAX_SAFE_INTEGER),
    ),
  }),
  v.object({type: v.literal('media.properties.refresh')}),
  v.object({type: v.literal('message.show'), message: layerSchemas.message}),
  v.object({
    type: v.literal('layer.clear'),
    target: v.picklist(['all', ...layerKinds]),
    transition: v.exactOptional(clearFadeSchema),
  }),
  v.object({
    type: v.literal('layer.clear.toggle'),
    target: v.picklist(['all', ...layerKinds]),
  }),
  v.object({type: v.literal('clear.undo')}),
  v.object({type: v.literal('item.restore')}),
  v.object({type: v.literal('item.toggle')}),
  v.object({type: v.literal('black.toggle')}),
  v.object({
    type: v.literal('output.set'),
    screenId: screenIdSchema,
    on: v.boolean(),
  }),
  v.object({type: v.literal('output.toggle'), screenId: screenIdSchema}),
  v.object({type: v.literal('prop.toggle'), propId: propIdSchema}),
  v.object({
    type: v.literal('timer.toggle'),
    timerId: timerIdSchema,
    off: v.picklist(['pause', 'reset']),
  }),
  v.object({
    type: v.literal('audio.toggle'),
    source: v.exactOptional(audioSourceSchema),
  }),
] as const;

const singleCommandSchema = v.pipe(
  plainObject,
  v.variant('type', singleCommandOptions),
);

const batchEnvelopeSchema = payloadObject({
  type: v.literal('live.batch'),
  input: v.exactOptional(liveInputSchema),
  commands: v.pipe(v.array(v.unknown()), v.maxLength(MAX_LIVE_BATCH_COMMANDS)),
});

const liveCommandSchema = v.pipe(
  plainObject,
  v.intersect([
    v.object({input: v.exactOptional(liveInputSchema)}),
    v.variant('type', [
      ...singleCommandOptions,
      v.object({
        type: v.literal('live.batch'),
        commands: v.pipe(
          v.array(singleCommandSchema),
          v.maxLength(MAX_LIVE_BATCH_COMMANDS),
        ),
      }),
    ]),
  ]),
);

/**
 * Checks a command that arrived over IPC. The error names the field that
 * failed, so the main process can log why it dropped the command. Unknown
 * envelope fields are dropped; screen configurations retain future fields.
 * Never throws.
 */
export function parseLiveCommand(
  value: unknown,
): Result<LiveCommand, PayloadError> {
  return checkPart(liveCommandSchema, value);
}

/** A normalized request plus the indexed errors of skipped batch children. */
export interface ParsedLiveCommandRequest {
  readonly command: LiveCommand;
  readonly rejected: readonly PayloadError[];
}

/**
 * Validates batch children independently, in order. Callers log every rejected
 * field before dispatching the normalized command. Envelope errors fail the
 * whole request. Single commands use the same strict parser as the type guard.
 */
export function parseLiveCommandRequest(
  value: unknown,
): Result<ParsedLiveCommandRequest, PayloadError> {
  const object = parsePayload(plainObject, value);
  if (!object.ok || object.value.type !== 'live.batch') {
    const parsed = parseLiveCommand(value);
    return parsed.ok
      ? {ok: true, value: {command: parsed.value, rejected: []}}
      : parsed;
  }
  const batch = parsePayload(batchEnvelopeSchema, value);
  if (!batch.ok) return batch;
  const commands: Array<v.InferOutput<typeof singleCommandSchema>> = [];
  const rejected: PayloadError[] = [];
  for (const [index, child] of batch.value.commands.entries()) {
    const parsed = checkPart(singleCommandSchema, child);
    if (parsed.ok) {
      commands.push(parsed.value);
    } else {
      const {field, message} = parsed.error;
      rejected.push({
        field: `commands.${index}${field === '' ? '' : `.${field}`}`,
        message,
      });
    }
  }
  return {ok: true, value: {command: {...batch.value, commands}, rejected}};
}
