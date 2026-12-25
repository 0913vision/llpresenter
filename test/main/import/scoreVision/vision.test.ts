import {describe, expect, it} from 'vitest';
import {
  bandAnswer,
  createVisionReader,
  pictureAnswers,
} from '@main/import/scoreVision/vision';
import {readMockLlmBody, startMockLlm} from '@fixtures/main/llmHttp';

describe('score vision responses', () => {
  it('cleans a band and rejects incomplete, empty or excessive text', () => {
    expect(bandAnswer('2 가나  다라!', 'stop')).toBe('가나 다라');
    expect(bandAnswer('4 가나 - 다라 - 마바', 'stop')).toBe('가나 다라 마바');
    expect(bandAnswer('가나', 'length')).toBe('');
    expect(bandAnswer('123', 'stop')).toBe('');
    expect(bandAnswer('가'.repeat(31), 'stop')).toBe('');
    expect(bandAnswer('가'.repeat(30), 'stop')).toBe('가'.repeat(30));
  });

  it('maps whole-picture lines only when their count agrees', () => {
    expect(pictureAnswers('가나\n다라', 'stop', 2)).toEqual(['가나', '다라']);
    expect(pictureAnswers('가나\n다라', 'stop', 3)).toEqual([]);
    expect(pictureAnswers('가나\n다라', 'length', 2)).toEqual([]);
  });

  it('sends PNG data and the respective grammar and token cap', async () => {
    const requests: unknown[] = [];
    const {endpoint} = await startMockLlm(async (request, response) => {
      expect(request.url).toBe('/v1/chat/completions');
      requests.push(await readMockLlmBody(request));
      response.end(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'stop',
              message: {content: requests.length === 1 ? '가나' : '가나\n다라'},
            },
          ],
        }),
      );
    });
    const reader = createVisionReader(endpoint);
    const image = Buffer.from('png');
    const {signal} = new AbortController();
    expect(await reader.band(image, signal)).toBe('가나');
    expect(await reader.picture(image, 2, signal)).toEqual(['가나', '다라']);
    expect(requests).toEqual([
      expect.objectContaining({
        temperature: 0,
        max_tokens: 40,
        grammar: 'root ::= [가-힣0-9 .,!?-]+',
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image_url',
                image_url: {url: 'data:image/png;base64,cG5n'},
              },
              {
                type: 'text',
                text: '이 그림은 찬송가 악보의 가사 한 줄입니다. 보이는 한글 가사를 그대로 적으십시오.',
              },
            ],
          },
        ],
      }),
      expect.objectContaining({
        max_tokens: 300,
        grammar: 'root ::= line ("\\n" line)*\nline ::= [가-힣 ]+',
      }),
    ]);
  });

  it('aborts a request while the server is still sending the body', async () => {
    let reached = (): void => undefined;
    const pending = new Promise<void>(resolve => {
      reached = resolve;
    });
    const {endpoint} = await startMockLlm(async (request, response) => {
      await readMockLlmBody(request);
      response.writeHead(200);
      response.write('{');
      reached();
    });
    const controller = new AbortController();
    const request = createVisionReader(endpoint).band(
      Buffer.from('png'),
      controller.signal,
    );
    await pending;
    controller.abort();
    await expect(request).rejects.toThrow();
  });
});
