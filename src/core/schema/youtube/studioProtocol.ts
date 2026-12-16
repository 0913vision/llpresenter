import * as v from 'valibot';

/** Longest page description a failed Studio run writes to the log. */
export const STUDIO_DETAIL_LIMIT = 400;

const TARGET = v.object({webSocketDebuggerUrl: v.string()});
const NEW_TARGET = v.object({targetId: v.string()});
const SESSION = v.object({sessionId: v.string()});
const RESPONSE = v.object({
  id: v.number(),
  result: v.optional(v.unknown()),
  error: v.optional(v.object({code: v.number(), message: v.string()})),
});
const EVALUATION = v.object({
  result: v.object({value: v.optional(v.unknown())}),
  exceptionDetails: v.optional(v.unknown()),
});
const NAVIGATION = v.object({errorText: v.optional(v.string())});
const SCREENSHOT_DATA_LIMIT = 16 * 1024 * 1024;
const SCREENSHOT = v.object({
  data: v.pipe(
    v.string(),
    v.nonEmpty(),
    v.maxLength(SCREENSHOT_DATA_LIMIT),
    v.base64(),
  ),
});
const PAGE_MARK = v.picklist([
  'header found',
  'expand clicked',
  'switch found',
]);
const PAGE = v.object({
  state: v.picklist(['waiting', 'done', 'on', 'off', 'paused', 'signed-out']),
  document: v.number(),
  /** What a failed run saw on the page: control counts and Studio's own labels, for the log. */
  detail: v.optional(v.pipe(v.string(), v.maxLength(STUDIO_DETAIL_LIMIT))),
  clickedAt: v.optional(v.pipe(v.number(), v.finite())),
  replayMarks: v.optional(
    v.pipe(
      v.array(v.tuple([PAGE_MARK, v.pipe(v.number(), v.finite())])),
      v.maxLength(3),
    ),
  ),
});

const NETWORK_ENVELOPE = v.object({
  sessionId: v.string(),
  method: v.string(),
  params: v.unknown(),
});
const NETWORK_END = v.object({
  requestId: v.string(),
  timestamp: v.pipe(v.number(), v.finite()),
});
const NETWORK_START = v.object({
  ...NETWORK_END.entries,
  wallTime: v.pipe(v.number(), v.finite()),
  request: v.object({
    url: v.string(),
    method: v.optional(v.string()),
    postData: v.optional(v.unknown()),
  }),
});
const POST_DATA = v.object({postData: v.string()});
const SAVE_BODY_LIMIT = 64 * 1024;
export const STUDIO_SAVE_PATH = '/youtubei/v1/video_manager/metadata_update';
const NETWORK_RESPONSE = v.object({
  ...NETWORK_END.entries,
  response: v.object({
    status: v.pipe(v.number(), v.integer(), v.minValue(100), v.maxValue(599)),
  }),
});

export type StudioReplayMark = v.InferOutput<typeof PAGE_MARK>;
export type StudioNetworkEvent = NonNullable<
  ReturnType<typeof parseStudioNetworkEvent>
>;

export type StudioPageResult = v.InferOutput<typeof PAGE>;
export type StudioCdpResponse = v.InferOutput<typeof RESPONSE>;

export function parseStudioTarget(input: unknown) {
  return v.parse(TARGET, input);
}

export function parseStudioNewTarget(input: unknown) {
  return v.parse(NEW_TARGET, input);
}

export function parseStudioSession(input: unknown) {
  return v.parse(SESSION, input);
}

export function parseStudioResponse(
  input: string,
): StudioCdpResponse | undefined {
  try {
    const parsed = v.safeParse(RESPONSE, JSON.parse(input));
    return parsed.success ? parsed.output : undefined;
  } catch {
    return undefined;
  }
}

export function parseStudioNavigation(input: unknown) {
  return v.parse(NAVIGATION, input);
}

export function parseStudioScreenshot(input: unknown) {
  return v.parse(SCREENSHOT, input);
}

export function parseStudioEvaluation(input: unknown) {
  return v.parse(EVALUATION, input);
}

export function parseStudioPage(input: unknown): StudioPageResult {
  return v.parse(PAGE, input);
}

export function studioSaveKeys(postData: unknown): string | null {
  if (typeof postData !== 'string' || postData.length > SAVE_BODY_LIMIT) {
    return null;
  }
  try {
    const body: unknown = JSON.parse(postData);
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return null;
    }
    return Object.keys(body).sort().join(',');
  } catch {
    return null;
  }
}

export function parseStudioRequestKeys(input: unknown): string | null {
  const parsed = v.safeParse(POST_DATA, input);
  return parsed.success ? studioSaveKeys(parsed.output.postData) : null;
}

export function parseStudioNetworkEvent(message: string, sessionId: string) {
  let input: unknown;
  try {
    input = JSON.parse(message);
  } catch {
    return;
  }
  const envelope = v.safeParse(NETWORK_ENVELOPE, input);
  if (!envelope.success || envelope.output.sessionId !== sessionId) return;
  const {method, params} = envelope.output;
  if (method === 'Network.responseReceived') {
    const response = v.safeParse(NETWORK_RESPONSE, params);
    if (!response.success) return;
    const {
      requestId,
      timestamp,
      response: {status},
    } = response.output;
    return {kind: 'response' as const, requestId, timestamp, status};
  }
  if (method === 'Network.requestWillBeSent') {
    const start = v.safeParse(NETWORK_START, params);
    if (!start.success) return;
    const {requestId, timestamp, wallTime, request} = start.output;
    const url = URL.parse(request.url);
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) return;
    return {
      kind: 'start' as const,
      requestId,
      timestamp,
      wallTime,
      path: url.pathname,
      method:
        request.method && /^[A-Za-z-]{1,24}$/u.test(request.method)
          ? request.method
          : undefined,
      ...(request.method === 'POST' &&
        url.pathname === STUDIO_SAVE_PATH &&
        request.postData !== undefined && {
          saveKeys: studioSaveKeys(request.postData),
        }),
    };
  }
  if (
    method === 'Network.loadingFinished' ||
    method === 'Network.loadingFailed'
  ) {
    const end = v.safeParse(NETWORK_END, params);
    if (end.success) {
      return {
        kind: 'end' as const,
        ...end.output,
        finished: method === 'Network.loadingFinished',
      };
    }
  }
  return undefined;
}
