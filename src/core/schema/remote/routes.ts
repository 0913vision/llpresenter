import * as v from 'valibot';
import {layerKinds, type ClearTarget} from '../live/live';
import type {LiveCommandType} from '../live/liveCommand';
import {liveNonBlankTextSchema} from '../live/liveLimits';
import {SLIDE_LIMITS} from '../slides/slide';

type OperationName<
  Prefix extends string,
  Command = LiveCommandType,
> = Command extends `${Prefix}.${infer Op}` ? Op : never;

type TimerOp = v.InferOutput<typeof timerOp>;
type AudioOp = v.InferOutput<typeof audioOp>;
type MessageOp = v.InferOutput<typeof messageOp>;

/** A recognized HTTP operation and its validated arguments. */
export type RemoteRoute =
  | {readonly kind: 'version'}
  | {readonly kind: 'commands'}
  | {readonly kind: 'command'; readonly id: string}
  | {readonly kind: 'service'}
  | {readonly kind: 'item'; readonly id: string; readonly slide?: number}
  | {readonly kind: 'macros'}
  | {readonly kind: 'macro'; readonly id: string}
  | {readonly kind: 'props'}
  | {readonly kind: 'prop'; readonly id: string}
  | {readonly kind: 'timers'}
  | {readonly kind: 'timer'; readonly id: string; readonly op: TimerOp}
  | {readonly kind: 'messages'}
  | {readonly kind: 'message'; readonly id: string; readonly op: MessageOp}
  | {readonly kind: 'stage'; readonly text: string}
  | {readonly kind: 'stage-clear'}
  | {readonly kind: 'audio'; readonly op: AudioOp}
  | {readonly kind: 'clear'; readonly layer: ClearTarget}
  | {readonly kind: 'screens'}
  | {readonly kind: 'screen'; readonly id: string; readonly on: boolean}
  | {readonly kind: 'status'}
  | {readonly kind: 'updates'};

interface RoutePattern {
  readonly method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  readonly path: string;
  /** Preserves the updates stream's original exact-path requirement. */
  readonly matchRawPath?: true;
}

interface RouteRequest {
  readonly method: string;
  readonly path: string;
  readonly parts: readonly string[];
  readonly body: unknown;
}

type RouteMatcher = (request: RouteRequest) => RemoteRoute | null;

const VERSION_PREFIX = '/v1/';
const identifier = v.pipe(v.string(), v.minLength(1), v.maxLength(200));
const noArguments = v.strictObject({});
const idArgument = v.strictObject({id: identifier});
const itemBody = v.strictObject({
  slide: v.optional(
    v.pipe(
      v.number(),
      v.integer(),
      v.minValue(1),
      v.maxValue(SLIDE_LIMITS.slides),
    ),
  ),
});
const stageBody = v.strictObject({text: liveNonBlankTextSchema});
const screenBody = v.strictObject({on: v.boolean()});
const timerOp = v.picklist(['start', 'pause', 'reset'] satisfies Array<
  OperationName<'timer'>
>);
const audioOp = v.picklist(['toggle', 'next', 'previous'] satisfies Array<
  OperationName<'audio'>
>);
const messageOp = v.picklist(['show', 'clear']);
const clearLayer = v.picklist(['all', ...layerKinds]);

const routes = [
  route({method: 'GET', path: '/v1/version'}, noArguments, () => ({
    kind: 'version',
  })),
  route({method: 'GET', path: '/v1/commands'}, noArguments, () => ({
    kind: 'commands',
  })),
  route({method: 'POST', path: '/v1/commands/{id}'}, idArgument, ({id}) => ({
    kind: 'command',
    id,
  })),
  route({method: 'GET', path: '/v1/service'}, noArguments, () => ({
    kind: 'service',
  })),
  route(
    {method: 'POST', path: '/v1/service/items/{id}/show'},
    v.strictObject({id: identifier, body: v.optional(itemBody, {})}),
    ({id, body: {slide}}) =>
      slide === undefined ? {kind: 'item', id} : {kind: 'item', id, slide},
  ),
  route({method: 'GET', path: '/v1/macros'}, noArguments, () => ({
    kind: 'macros',
  })),
  route({method: 'POST', path: '/v1/macros/{id}/run'}, idArgument, ({id}) => ({
    kind: 'macro',
    id,
  })),
  route({method: 'GET', path: '/v1/props'}, noArguments, () => ({
    kind: 'props',
  })),
  route(
    {method: 'POST', path: '/v1/props/{id}/toggle'},
    idArgument,
    ({id}) => ({kind: 'prop', id}),
  ),
  route({method: 'GET', path: '/v1/timers'}, noArguments, () => ({
    kind: 'timers',
  })),
  route(
    {method: 'POST', path: '/v1/timers/{id}/{op}'},
    v.strictObject({id: identifier, op: timerOp}),
    ({id, op}) => ({kind: 'timer', id, op}),
  ),
  route({method: 'GET', path: '/v1/messages'}, noArguments, () => ({
    kind: 'messages',
  })),
  route(
    {method: 'POST', path: '/v1/messages/{id}/{op}'},
    v.strictObject({id: identifier, op: messageOp}),
    ({id, op}) => ({kind: 'message', id, op}),
  ),
  route(
    {method: 'PUT', path: '/v1/stage/message'},
    v.strictObject({body: stageBody}),
    ({body: {text}}) => ({kind: 'stage', text}),
  ),
  route({method: 'DELETE', path: '/v1/stage/message'}, noArguments, () => ({
    kind: 'stage-clear',
  })),
  route(
    {method: 'POST', path: '/v1/audio/{op}'},
    v.strictObject({op: audioOp}),
    ({op}) => ({kind: 'audio', op}),
  ),
  route(
    {method: 'POST', path: '/v1/clear/{layer}'},
    v.strictObject({layer: clearLayer}),
    ({layer}) => ({kind: 'clear', layer}),
  ),
  route({method: 'GET', path: '/v1/screens'}, noArguments, () => ({
    kind: 'screens',
  })),
  route(
    {method: 'PUT', path: '/v1/screens/{id}'},
    v.strictObject({id: identifier, body: screenBody}),
    ({id, body: {on}}) => ({kind: 'screen', id, on}),
  ),
  route({method: 'GET', path: '/v1/status'}, noArguments, () => ({
    kind: 'status',
  })),
  route(
    {method: 'GET', path: '/v1/status/updates', matchRawPath: true},
    noArguments,
    () => ({kind: 'updates'}),
  ),
];

/** Matches a documented method and path and checks its body. */
export function parseRemoteRoute(
  method: string,
  path: string,
  body?: unknown,
): RemoteRoute | null {
  const parts = decodePath(path);
  if (parts === null) return null;
  const request = {method, path, parts, body};
  for (const match of routes) {
    const matched = match(request);
    if (matched !== null) return matched;
  }
  return null;
}

/** Builds a matcher that validates the arguments before creating a route. */
function route<Input>(
  {method, path, matchRawPath}: RoutePattern,
  schema: v.GenericSchema<unknown, Input>,
  build: (input: Input) => RemoteRoute,
): RouteMatcher {
  const pattern = path.slice(VERSION_PREFIX.length).split('/');
  return request => {
    if (request.method !== method) return null;
    if (matchRawPath && request.path !== path) return null;
    const params = matchPath(pattern, request.parts);
    if (params === null) return null;
    const input =
      request.body === undefined ? params : {...params, body: request.body};
    const parsed = v.safeParse(schema, input);
    return parsed.success ? build(parsed.output) : null;
  };
}

/** Decodes and validates each segment of a remote request path. */
function decodePath(path: string): readonly string[] | null {
  if (
    !path.startsWith(VERSION_PREFIX) ||
    path.includes('?') ||
    path.includes('#')
  ) {
    return null;
  }
  try {
    const parts = path
      .slice(VERSION_PREFIX.length)
      .split('/')
      .map(decodeURIComponent);
    return parts.every(part => v.is(identifier, part) && !part.includes('/'))
      ? parts
      : null;
  } catch {
    return null;
  }
}

/** Captures named parameters when every literal segment matches. */
function matchPath(
  pattern: readonly string[],
  parts: readonly string[],
): Record<string, string> | null {
  if (pattern.length !== parts.length) return null;
  const params: Record<string, string> = {};
  for (const [index, part] of parts.entries()) {
    const segment = pattern[index];
    if (segment?.startsWith('{')) {
      params[segment.slice(1, -1)] = part;
    } else if (segment !== part) {
      return null;
    }
  }
  return params;
}
