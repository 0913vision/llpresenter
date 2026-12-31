import type {Logger} from '../../base/log';
import {chat} from './http';

const TIMEOUT_MS = 10_000;
const PROMPT =
  '다음은 악보에서 읽은 가사 한 줄입니다. 글자는 바꾸지 말고 띄어쓰기만 바르게 고쳐서 그 한 줄만 적으십시오.';
const EXAMPLES = [
  {role: 'user', content: '아침에창 문을 열 었네'},
  {role: 'assistant', content: '아침에 창문을 열었네'},
  {role: 'user', content: '작 은새가 나 무에앉 네'},
  {role: 'assistant', content: '작은 새가 나무에 앉네'},
];

export function spacingGrammar(letters: readonly string[]): string {
  return `root ::= ${letters.map(letter => JSON.stringify(letter)).join(' " "? ')}`;
}

export async function spaceLyric({
  endpoint,
  line,
  signal,
  log,
}: {
  readonly endpoint: string;
  readonly line: string;
  readonly signal: AbortSignal;
  readonly log: Pick<Logger, 'warn'>;
}): Promise<string> {
  const plain = line.replaceAll(' ', '');
  const letters = Array.from(plain);
  if (letters.length < 2) return line;
  try {
    const choice = await chat(
      endpoint,
      {
        messages: [
          {role: 'system', content: PROMPT},
          ...EXAMPLES,
          {role: 'user', content: line},
        ],
        temperature: 0,
        max_tokens: 2 * letters.length + 4,
        grammar: spacingGrammar(letters),
      },
      {timeoutMs: TIMEOUT_MS, signal},
    );
    const answer = choice.message.content;
    if (choice.finish_reason === 'length') {
      throw new Error('Token limit reached');
    }
    if (answer.replaceAll(' ', '') !== plain) {
      throw new Error('Letters changed');
    }
    if (answer.trim() !== answer || answer.includes('  ')) {
      throw new Error('Invalid spaces');
    }
    return answer;
  } catch (error) {
    if (!signal.aborted) log.warn('Score lyric spacing failed', error);
    return line;
  }
}
