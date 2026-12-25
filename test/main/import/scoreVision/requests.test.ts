import {expect, it} from 'vitest';
import {createLlmRequests} from '@main/import/scoreVision/requests';
import {readMockLlmBody, startMockLlm} from '@fixtures/main/llmHttp';

it('waits for the first score band before sending the next', async () => {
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
    response.end(
      '{"choices":[{"finish_reason":"stop","message":{"content":"가나"}}]}',
    );
  });
  const requests = createLlmRequests(endpoint);
  const {signal} = new AbortController();
  const band = requests.band(Buffer.from('one'), signal);
  await first;
  const next = requests.band(Buffer.from('two'), signal);
  expect(calls).toEqual(['/v1/chat/completions']);
  release();
  await Promise.all([band, next]);
  expect(calls).toEqual(['/v1/chat/completions', '/v1/chat/completions']);
});
