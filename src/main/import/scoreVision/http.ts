import {parseLlmChat} from '@core/schema/scoreVision/llmResponse';

/** The address of the local language model server. */
export const DEFAULT_ENDPOINT = 'http://127.0.0.1:8080';

export async function chat(
  endpoint: string,
  body: object,
  {
    timeoutMs,
    signal,
  }: {readonly timeoutMs: number; readonly signal: AbortSignal},
) {
  const reply = await fetchJson({
    url: `${endpoint}/v1/chat/completions`,
    init: {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body),
    },
    timeoutMs,
    signal,
  });
  const parsed = parseLlmChat(reply);
  const choice = parsed.ok ? parsed.value.choices[0] : undefined;
  if (!choice) throw new Error('Missing vision response');
  return choice;
}

/** The timeout covers both the response headers and the JSON body. */
export async function fetchJson({
  url,
  init,
  timeoutMs,
  signal,
}: {
  readonly url: string;
  readonly init: RequestInit;
  readonly timeoutMs: number;
  readonly signal: AbortSignal | undefined;
}): Promise<unknown> {
  signal?.throwIfAborted();
  const target = new URL(url);
  if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1') {
    throw new Error('Local LLM requests require IPv4 loopback HTTP');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      redirect: 'error',
      signal: signal
        ? AbortSignal.any([signal, controller.signal])
        : controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}
