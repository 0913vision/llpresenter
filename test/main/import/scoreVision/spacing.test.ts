import {afterEach, expect, it, vi} from 'vitest';
import {spacingGrammar, spaceLyric} from '@main/import/scoreVision/spacing';
afterEach(() => vi.unstubAllGlobals());

it('escapes literals and permits a single space only between letters', () => {
  expect(spacingGrammar(['가', '"', '\\'])).toBe(
    String.raw`root ::= "가" " "? "\"" " "? "\\"`,
  );
  expect(spacingGrammar(['가'])).toBe('root ::= "가"');
  const grammar = spacingGrammar(Array.from('가'.repeat(30)));
  expect(grammar.match(/"가"/gu)).toHaveLength(30);
  expect(grammar.match(/" "\?/gu)).toHaveLength(29);
});

const endpoint = 'http://127.0.0.1:8080';
const {signal} = new AbortController();

it('sends the instruction, both examples and the input in one user message', async () => {
  const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
    Response.json({
      choices: [{finish_reason: 'stop', message: {content: '봄이 왔네'}}],
    }),
  );
  vi.stubGlobal('fetch', mockFetch);
  await spaceLyric({endpoint, line: '봄 이왔네', signal, log: {warn: vi.fn()}});
  const body = mockFetch.mock.calls[0]?.[1]?.body;
  if (typeof body !== 'string') throw new Error('Expected a JSON request');
  expect(JSON.parse(body)).toEqual({
    messages: [
      {
        role: 'user',
        content: [
          '다음은 악보에서 읽은 가사 한 줄입니다. 글자는 바꾸지 말고 띄어쓰기만 바르게 고쳐서 그 한 줄만 적으십시오.',
          '아침에창 문을 열 었네 -> 아침에 창문을 열었네',
          '작 은새가 나 무에앉 네 -> 작은 새가 나무에 앉네',
          '봄 이왔네',
        ].join('\n'),
      },
    ],
    temperature: 0,
    max_tokens: 12,
    grammar: spacingGrammar(Array.from('봄이왔네')),
  });
});

it.each([
  ['stop', '봄이 왔네', '봄이 왔네'],
  ['stop', '봄이 갔네', '봄 이왔네'],
  ['length', '봄이 왔네', '봄 이왔네'],
  ['stop', '봄이  왔네', '봄 이왔네'],
  ['stop', ' 봄이 왔네', '봄 이왔네'],
])(
  'checks %s response "%s" before using new spaces',
  async (finishReason, content, expected) => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        choices: [{finish_reason: finishReason, message: {content}}],
      }),
    );
    vi.stubGlobal('fetch', mockFetch);
    const warn = vi.fn();
    expect(
      await spaceLyric({endpoint, line: '봄 이왔네', signal, log: {warn}}),
    ).toBe(expected);
    expect(warn).toHaveBeenCalledTimes(content === expected ? 0 : 1);
    expect(mockFetch).toHaveBeenCalledOnce();
    expect(mockFetch.mock.calls[0]?.[1]?.body).toContain('"max_tokens":12');
  },
);

it('skips a single letter and keeps the original on a timeout', async () => {
  const warn = vi.fn();
  const mockFetch = vi.fn().mockRejectedValueOnce(new Error('timeout'));
  vi.stubGlobal('fetch', mockFetch);
  expect(await spaceLyric({endpoint, line: '봄', signal, log: {warn}})).toBe(
    '봄',
  );
  expect(mockFetch).not.toHaveBeenCalled();
  expect(await spaceLyric({endpoint, line: '봄이', signal, log: {warn}})).toBe(
    '봄이',
  );
  expect(mockFetch).toHaveBeenCalledOnce();
  expect(warn).toHaveBeenCalledOnce();
});
