import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';

const probabilityEntry = payloadObject({
  tok_str: v.optional(v.string()),
  token: v.optional(v.string()),
  prob: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(1))),
  logprob: v.optional(v.pipe(v.number(), v.maxValue(0))),
});
const completionSchema = payloadObject({
  content: v.optional(v.string()),
  completion_probabilities: v.optional(
    v.array(
      payloadObject({
        probs: v.optional(v.array(probabilityEntry)),
        top_logprobs: v.optional(v.array(probabilityEntry)),
      }),
    ),
  ),
});
const healthSchema = payloadObject({status: v.string()});
const chatSchema = payloadObject({
  choices: v.pipe(
    v.array(
      payloadObject({
        finish_reason: v.string(),
        message: payloadObject({
          content: v.pipe(v.string(), v.maxLength(4000)),
        }),
      }),
    ),
    v.length(1),
  ),
});

const propsSchema = payloadObject({
  modalities: payloadObject({vision: v.boolean()}),
});

export function parseLlmProps(value: unknown) {
  return parsePayload(propsSchema, value);
}

export function parseLlmChat(value: unknown) {
  return parsePayload(chatSchema, value);
}

/**
 * Checks an answer of the local AI server's completion call: its text, and for
 * each token the probabilities of the candidates.
 */
export function parseLlmCompletion(value: unknown) {
  return parsePayload(completionSchema, value);
}

/** Checks the local AI server's health answer. */
export function parseLlmHealth(value: unknown) {
  return parsePayload(healthSchema, value);
}
