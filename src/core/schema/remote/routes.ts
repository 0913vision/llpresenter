import * as v from 'valibot';
import {liveNonBlankTextSchema} from '../live/liveLimits';
import {SLIDE_LIMITS} from '../slides/slide';

/** A recognized HTTP operation and its validated arguments. */
export interface RemoteRoute {
  readonly name: string;
  readonly id?: string | undefined;
  readonly op?: string | undefined;
  readonly body?: Readonly<Record<string, unknown>> | undefined;
}

const identifier = v.pipe(v.string(), v.minLength(1), v.maxLength(200));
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
const stageBody = v.strictObject({
  text: liveNonBlankTextSchema,
});
const screenBody = v.strictObject({on: v.boolean()});

/** Matches a documented method and path and checks its body. */
export function parseRemoteRoute(
  method: string,
  path: string,
  body?: unknown,
): RemoteRoute | null {
  if (!path.startsWith('/v1/') || path.includes('?') || path.includes('#')) {
    return null;
  }
  let parts: string[];
  try {
    parts = path.slice(4).split('/').map(decodeURIComponent);
  } catch {
    return null;
  }
  if (
    parts.some(
      part => !v.safeParse(identifier, part).success || part.includes('/'),
    )
  ) {
    return null;
  }
  const [first, second, third, fourth] = parts;
  const acceptsBody =
    (method === 'POST' && first === 'service' && second === 'items') ||
    (method === 'PUT' && (first === 'screens' || first === 'stage'));
  if (!acceptsBody && body !== undefined) return null;
  if (
    method === 'GET' &&
    parts.length === 1 &&
    [
      'version',
      'commands',
      'service',
      'macros',
      'props',
      'timers',
      'messages',
      'screens',
      'status',
    ].includes(first ?? '')
  ) {
    return {name: first ?? ''};
  }
  if (method === 'GET' && path === '/v1/status/updates') {
    return {name: 'updates'};
  }
  if (method === 'POST' && parts.length === 2 && first === 'commands') {
    return {name: 'command', id: second};
  }
  if (
    method === 'POST' &&
    parts.length === 4 &&
    first === 'service' &&
    second === 'items' &&
    fourth === 'show'
  ) {
    const parsed = v.safeParse(itemBody, body === undefined ? {} : body);
    return parsed.success
      ? {name: 'item', id: third, body: parsed.output}
      : null;
  }
  if (
    method === 'POST' &&
    parts.length === 3 &&
    ((first === 'macros' && third === 'run') ||
      (first === 'props' && third === 'toggle') ||
      (first === 'timers' &&
        ['start', 'pause', 'reset'].includes(third ?? '')) ||
      (first === 'messages' && ['show', 'clear'].includes(third ?? '')))
  ) {
    return {name: first, id: second, op: third};
  }
  if (parts.length === 2 && first === 'stage' && second === 'message') {
    if (method === 'DELETE') return {name: 'stage-clear'};
    if (method === 'PUT') {
      const parsed = v.safeParse(stageBody, body);
      return parsed.success ? {name: 'stage', body: parsed.output} : null;
    }
  }
  if (
    method === 'POST' &&
    parts.length === 2 &&
    ((first === 'audio' &&
      ['toggle', 'next', 'previous'].includes(second ?? '')) ||
      (first === 'clear' &&
        ['all', 'slide', 'media', 'prop', 'audio', 'message'].includes(
          second ?? '',
        )))
  ) {
    return {name: first, op: second};
  }
  if (method === 'PUT' && parts.length === 2 && first === 'screens') {
    const parsed = v.safeParse(screenBody, body);
    return parsed.success
      ? {name: 'screen', id: second, body: parsed.output}
      : null;
  }
  return null;
}
