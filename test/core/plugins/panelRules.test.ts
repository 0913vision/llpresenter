import {expect, it} from 'vitest';
import {
  acceptsAction,
  applyPanelPatch,
  restoreKept,
  uniqueManifests,
} from '@core/plugins';
import type {PluginRow} from '@core/schema/plugins/panel';

const choice: PluginRow = {
  id: 'mode',
  label: 'Mode',
  kind: 'choice',
  keep: true,
  value: 'a',
  options: [
    {value: 'a', label: 'A'},
    {value: 'b', label: 'B'},
  ],
};

it('patches compatible properties together and clears reasons', () => {
  const patch = {
    options: [{value: 'b', label: 'B'}],
    value: 'b',
    disabled: null,
  };
  expect(applyPanelPatch({...choice, disabled: 'Offline'}, patch)).toEqual({
    ...choice,
    options: patch.options,
    value: 'b',
  });
  expect(applyPanelPatch(choice, {options: patch.options})).toBeUndefined();
  expect(applyPanelPatch(choice, {text: 'invalid'})).toBeUndefined();
});

it('validates operator input against an enabled row', () => {
  expect(acceptsAction(choice, {id: 'mode', value: 'b'})).toBe(true);
  expect(acceptsAction(choice, {id: 'mode', value: 'c'})).toBe(false);
  expect(
    acceptsAction({...choice, disabled: 'Offline'}, {id: 'mode', value: 'b'}),
  ).toBe(false);
});

it('restores compatible kept values but never makes a password a panel value', () => {
  const secret: PluginRow = {
    id: 'password',
    label: 'Password',
    kind: 'secret',
    keep: true,
  };
  expect(
    restoreKept([choice, secret], {mode: 'b', password: 'private'}),
  ).toEqual([{...choice, value: 'b'}, secret]);
  expect(restoreKept([choice], {mode: 'old-option'})).toEqual([choice]);
  expect(restoreKept([{...choice, keep: false}], {mode: 'b'})[0]).toMatchObject(
    {value: 'a'},
  );
});

it('chooses the first manifest already in folder order for each ID', () => {
  const manifest = {
    id: 'clock',
    api: 1 as const,
    name: 'Clock',
    main: 'clock.js',
    version: '1',
  };
  const a = {name: 'a', manifest};
  const b = {name: 'b', manifest};
  const c = {name: 'c', manifest: {...manifest, id: 'other'}};
  expect([...uniqueManifests([a, b, c])]).toEqual([b]);
});
