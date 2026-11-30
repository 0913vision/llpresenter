import {settingsDocument} from '@fixtures/core/settingsDocument';
import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {createTimerId} from '@core/schema/common/ids';
import {parseLiveCommand} from '@core/schema/live/liveCommand';
import type {SkippedLiveCommand} from '@main/live/registry/sliceRegistry';
import {startOverlays} from '@main/live/overlays/overlays';
import {LiveStore} from '@main/live/store';
import {recordingLogger} from '@fixtures/main/displays/testing';
import {
  CAPTIONS,
  MAIN,
  overlaySettings,
  overlayUuid,
  STAGE,
} from '@fixtures/core/overlays';

const SECOND_STAGE = overlayUuid(60);
const SERMON = overlayUuid(63);

function setup() {
  const store = new LiveStore();
  const settings = overlaySettings();
  settings.update(
    settingsDocument('screens', {
      screens: [
        {id: MAIN, name: 'Main', kind: 'audience', method: 'fullscreen'},
        {id: CAPTIONS, name: 'Captions', kind: 'audience', method: 'capture'},
        {id: STAGE, name: 'Stage', kind: 'stage', method: 'fullscreen'},
        {id: SECOND_STAGE, name: 'Band', kind: 'stage', method: 'window'},
      ],
    }),
  );
  settings.update(
    settingsDocument('timers', {
      timers: [{id: SERMON, name: '설교', kind: 'countdown', duration: 60}],
    }),
  );
  onTestFinished(store.connectSettings(settings.reader));
  const skipped = vi.fn<(skip: SkippedLiveCommand) => void>();
  const send = (value: object): boolean => {
    const command = parseLiveCommand(value);
    if (!command.ok) throw new Error(JSON.stringify(command.error));
    return store.dispatch(command.value, undefined, skipped);
  };
  return {store, settings, skipped, send};
}

describe('stage.timer.set', () => {
  it('chooses and clears the stage 타이머', () => {
    const {store, send} = setup();
    expect(send({type: 'stage.timer.set', timerId: SERMON})).toBe(true);
    expect(send({type: 'stage.timer.set', timerId: SERMON})).toBe(false);
    expect(send({type: 'stage.timer.set', timerId: null})).toBe(true);
    expect(store.state).not.toHaveProperty('stageTimerId');
    expect(send({type: 'stage.timer.set', timerId: null})).toBe(false);
  });

  it('skips a missing 타이머', () => {
    const {store, skipped, send} = setup();
    send({type: 'stage.timer.set', timerId: overlayUuid(92)});
    expect(skipped).toHaveBeenCalledWith(
      expect.objectContaining({reason: 'missing-target'}),
    );
    expect(store.state).not.toHaveProperty('stageTimerId');
  });
});

it('releases a deleted timer from the stage and restores only its list entry', async () => {
  const store = new LiveStore();
  const settings = overlaySettings();
  const original = settingsDocument('timers', {
    timers: [{id: SERMON, name: '설교', kind: 'countdown', duration: 60}],
  });
  const deleted = settingsDocument('timers', {timers: []});
  settings.update(original);
  onTestFinished(
    startOverlays({
      store,
      settings: Promise.resolve(settings.reader),
      log: recordingLogger(),
    }),
  );
  await Promise.resolve();
  const timerId = createTimerId(SERMON);
  const choose = {type: 'stage.timer.set', timerId} as const;
  expect(store.dispatch(choose)).toBe(true);
  expect(store.dispatch({type: 'timer.start', timerId})).toBe(true);

  settings.update(deleted);
  expect(store.state.stageTimerId).toBeUndefined();
  expect(store.state.timers).toEqual({});
  expect(store.dispatch(choose)).toBe(false);

  settings.update(original);
  expect(store.state.stageTimerId).toBeUndefined();
  expect(store.state.timers).toEqual({});
  expect(store.dispatch(choose)).toBe(true);

  settings.update(deleted);
  expect(store.state.stageTimerId).toBeUndefined();
});
