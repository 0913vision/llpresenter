import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';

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

/** Checks the local AI server's health answer. */
export function parseLlmHealth(value: unknown) {
  return parsePayload(healthSchema, value);
}
