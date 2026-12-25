import {describe, expect, it} from 'vitest';
import {
  parseLlmHealth,
  parseLlmChat,
  parseLlmProps,
} from '@core/schema/scoreVision/llmResponse';

describe('local LLM response schemas', () => {
  it('checks vision capabilities and a single bounded chat choice', () => {
    expect(parseLlmProps({modalities: {vision: true, audio: false}}).ok).toBe(
      true,
    );
    expect(parseLlmProps({modalities: {vision: false}}).ok).toBe(true);
    expect(parseLlmProps({modalities: {vision: 'true'}}).ok).toBe(false);
    expect(parseLlmProps({}).ok).toBe(false);
    expect(
      parseLlmChat({
        choices: [{finish_reason: 'stop', message: {content: '가나'}}],
      }).ok,
    ).toBe(true);
    expect(parseLlmChat({choices: []}).ok).toBe(false);
    expect(
      parseLlmChat({choices: [{finish_reason: 'stop', message: {content: 2}}]})
        .ok,
    ).toBe(false);
  });
  it('checks health bodies before they enter main', () => {
    expect(parseLlmHealth({status: 'ok', slots: 1})).toEqual({
      ok: true,
      value: {status: 'ok'},
    });
    expect(parseLlmHealth({status: 'loading'}).ok).toBe(true);
    for (const body of [null, [], {}, {status: true}]) {
      expect(parseLlmHealth(body).ok).toBe(false);
    }
  });
});
