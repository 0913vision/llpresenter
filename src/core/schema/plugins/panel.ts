import * as v from 'valibot';
import {parsePayload, payloadObject, plainObject} from '../common/payload';

export const MAX_PANEL_ROWS = 100;
export const MAX_PANEL_TEXT = 500;
const MAX_KEPT_VALUES = MAX_PANEL_ROWS * 2;
export const ACTION_TIMEOUT_MS = 30_000;

export const rowId = v.pipe(v.string(), v.regex(/^[\x21-\x7e]{1,40}$/));
const label = v.pipe(v.string(), v.maxLength(40));
const note = v.pipe(v.string(), v.maxLength(200));
export const panelText = v.pipe(v.string(), v.maxLength(MAX_PANEL_TEXT));
const number = v.pipe(v.number(), v.finite());
const positive = v.pipe(number, v.gtValue(0));
export const fieldValue = v.union([panelText, number, v.boolean()]);
const option = payloadObject({value: panelText, label});
const options = v.pipe(
  v.array(option),
  v.maxLength(100),
  v.check(
    entries =>
      new Set(entries.map(entry => entry.value)).size === entries.length,
  ),
);
const common = {
  id: rowId,
  label,
  disabled: v.exactOptional(panelText),
  note: v.exactOptional(note),
};
const keep = v.exactOptional(v.boolean());
export const panelRow = v.pipe(
  v.variant('kind', [
    v.object({...common, kind: v.literal('heading')}),
    v.object({...common, kind: v.literal('value'), text: panelText}),
    v.object({...common, kind: v.literal('text'), keep, value: panelText}),
    v.object({...common, kind: v.literal('secret'), keep}),
    v.object({
      ...common,
      kind: v.literal('number'),
      keep,
      value: number,
      min: v.exactOptional(number),
      max: v.exactOptional(number),
      step: v.exactOptional(positive),
    }),
    v.object({...common, kind: v.literal('toggle'), keep, value: v.boolean()}),
    v.object({
      ...common,
      kind: v.literal('choice'),
      keep,
      value: panelText,
      options,
    }),
    v.object({
      ...common,
      kind: v.literal('button'),
      confirm: v.exactOptional(panelText),
    }),
  ]),
  v.check(
    row =>
      (row.kind !== 'number' ||
        ((row.min === undefined || row.value >= row.min) &&
          (row.max === undefined || row.value <= row.max))) &&
      (row.kind !== 'choice' ||
        row.options.some(option => option.value === row.value)),
  ),
);
export const panelRows = v.pipe(
  v.array(v.pipe(plainObject, panelRow)),
  v.maxLength(MAX_PANEL_ROWS),
  v.check(rows => new Set(rows.map(row => row.id)).size === rows.length),
);
export const panelPatch = v.pipe(
  plainObject,
  v.strictObject({
    label: v.exactOptional(label),
    text: v.exactOptional(panelText),
    value: v.exactOptional(fieldValue),
    options: v.exactOptional(options),
    disabled: v.exactOptional(v.nullable(panelText)),
    note: v.exactOptional(v.nullable(note)),
  }),
);

export const panelAction = payloadObject({
  id: rowId,
  value: v.exactOptional(fieldValue),
});

export const keptValues = v.pipe(
  plainObject,
  v.check(value => Object.keys(value).length <= MAX_KEPT_VALUES),
  v.transform(value => Object.entries(value)),
  v.array(v.tuple([rowId, fieldValue])),
  v.transform(entries => Object.fromEntries<PluginValue>(entries)),
);

export type PluginRow = v.InferOutput<typeof panelRow>;
export type PluginPatch = v.InferOutput<typeof panelPatch>;
export type PluginAction = v.InferOutput<typeof panelAction>;
export type PluginValue = v.InferOutput<typeof fieldValue>;
export type KeptValues = v.InferOutput<typeof keptValues>;

export function parsePanelRow(value: unknown) {
  return parsePayload(v.pipe(plainObject, panelRow), value);
}
export function parsePanelRows(value: unknown) {
  return parsePayload(panelRows, value);
}
export function parsePanelPatch(value: unknown) {
  return parsePayload(panelPatch, value);
}
export function parseKeptValues(value: unknown) {
  return parsePayload(keptValues, value);
}
