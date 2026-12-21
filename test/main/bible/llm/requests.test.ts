import {expect, it} from 'vitest';
import {createLlmRequests} from '@main/bible/llm/requests';
import {readMockLlmBody, startMockLlm} from '@fixtures/main/llmHttp';

it('gives a queued Bible comparison the turn before the next score band', async () => {
  const calls: string[] = [];
  let reached = (): void => undefined;
  let release = (): void => undefined;
  const first = new Promise<void>(resolve => {
    reached = resolve;
  });
  const held = new Promise<void>(resolve => {
    release = resolve;
  });
  const {endpoint} = await startMockLlm(async (request, response) => {
    await readMockLlmBody(request);
    const path = request.url ?? '';
    calls.push(path);
    if (calls.length === 1) {
      reached();
      await held;
    }
    if (path === '/completion') {
      response.end('{"content":"1"}');
    } else {
      response.end(
        '{"choices":[{"finish_reason":"stop","message":{"content":"가나"}}]}',
      );
    }
  });
  const requests = createLlmRequests(endpoint);
  const {signal} = new AbortController();
  const band = requests.band(Buffer.from('one'), signal);
  await first;
  const bible = requests.choose(
    {
      lookupId: 'lookup',
      fullText: 'one two',
      remaining: 'one two',
      candidates: ['one', 'one two'],
    },
    signal,
  );
  const next = requests.band(Buffer.from('two'), signal);
  release();
  await Promise.all([band, bible, next]);
  expect(calls).toEqual([
    '/v1/chat/completions',
    '/completion',
    '/completion',
    '/v1/chat/completions',
  ]);
});
