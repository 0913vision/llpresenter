import {parseLlmChat} from '@core/schema/scoreVision/llmResponse';
import {fetchJson} from './http';

export function cleanLyric(text: string): string {
  return text
    .replace(/[^가-힣 ]/gu, '')
    .replace(/ +/gu, ' ')
    .trim();
}

export function bandAnswer(text: string, finish: string): string {
  const lyric = cleanLyric(text);
  const count = lyric.replace(/ /gu, '').length;
  return finish === 'length' || count > 30 ? '' : lyric;
}

export function pictureAnswers(
  text: string,
  finish: string,
  count: number,
): string[] {
  const lines = text.trim().split('\n').map(cleanLyric);
  return finish !== 'length' && lines.length === count ? lines : [];
}

export function createVisionReader(endpoint: string) {
  async function read(image: Buffer, whole: boolean, signal: AbortSignal) {
    const body = await fetchJson({
      url: `${endpoint}/v1/chat/completions`,
      init: {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'image_url',
                  image_url: {
                    url: `data:image/png;base64,${image.toString('base64')}`,
                  },
                },
                {
                  type: 'text',
                  text: whole
                    ? '이 그림은 찬송가 악보입니다. 오선 아래에 인쇄된 한글 가사를 위에서부터 한 줄씩 그대로 적으십시오. 제목, 절 번호, 음표 기호는 적지 말고 가사만 적으십시오.'
                    : '이 그림은 찬송가 악보의 가사 한 줄입니다. 보이는 한글 가사를 그대로 적으십시오.',
                },
              ],
            },
          ],
          temperature: 0,
          max_tokens: whole ? 300 : 40,
          grammar: whole
            ? 'root ::= line ("\\n" line)*\nline ::= [가-힣 ]+'
            : 'root ::= [가-힣0-9 .,!?-]+',
        }),
      },
      timeoutMs: whole ? 120_000 : 60_000,
      signal,
    });
    const parsed = parseLlmChat(body);
    const choice = parsed.ok ? parsed.value.choices[0] : undefined;
    if (!choice) throw new Error('Missing vision response');
    return choice;
  }
  return {
    async band(image: Buffer, signal: AbortSignal) {
      const choice = await read(image, false, signal);
      return bandAnswer(choice.message.content, choice.finish_reason);
    },
    async picture(image: Buffer, count: number, signal: AbortSignal) {
      const choice = await read(image, true, signal);
      return pictureAnswers(
        choice.message.content,
        choice.finish_reason,
        count,
      );
    },
  };
}
