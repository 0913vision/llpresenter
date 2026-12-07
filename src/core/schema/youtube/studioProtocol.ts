import * as v from 'valibot';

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
const PAGE = v.object({
  state: v.picklist(['waiting', 'done', 'on', 'off', 'signed-out']),
  document: v.number(),
});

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

export function parseStudioEvaluation(input: unknown) {
  return v.parse(EVALUATION, input);
}

export function parseStudioPage(input: unknown): StudioPageResult {
  return v.parse(PAGE, input);
}
