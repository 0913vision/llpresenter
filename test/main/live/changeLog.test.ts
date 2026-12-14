import {expect, it, vi} from 'vitest';
import {DEFAULT_BIBLE_ID, parseMacroId} from '@core/schema/common/ids';
import type {SlideLayer} from '@core/schema/live/live';
import {shownText} from '@fixtures/core/liveSlide';
import {
  CAPTIONS,
  MAIN,
  overlaySettings,
  overlayUuid,
} from '@fixtures/core/overlays';
import {expectSuccess} from '@fixtures/core/schema/testHelpers';
import {settingsDocument} from '@fixtures/core/settingsDocument';
import {LiveStore} from '@main/live/store';

function setup() {
  const store = new LiveStore(undefined, () => 1000);
  const log = {info: vi.fn(), error: vi.fn()};
  store.connectChangeLog(log);
  return {store, log};
}

function slide(fields: Partial<SlideLayer> = {}): SlideLayer {
  return {
    ...shownText('Private slide text'),
    itemId: 'item',
    title: 'Item title',
    position: 1,
    sequenceLength: 4,
    ...fields,
  };
}

it.each(['song', 'sermon', 'liturgy', 'notice', 'blank', 'media'] as const)(
  'records the committed %s slide without its text or slide id',
  kind => {
    const {store, log} = setup();
    store.dispatch({
      type: 'slide.show',
      slide: slide({kind}),
      origin: 'grid-click',
    });
    expect(log.info).toHaveBeenCalledExactlyOnceWith('live change', {
      action: 'show',
      source: kind,
      itemId: 'item',
      title: 'Item title',
      index: 2,
      count: 4,
      input: 'click',
      screens: [],
    });
  },
);

it.each([undefined, 'quick-bible', 'quick-bible-finder'] as const)(
  'records the actual verse and translation for %s',
  source => {
    const {store, log} = setup();
    const {reader} = overlaySettings();
    store.connectSettings({
      ...reader,
      get: name =>
        name === 'bible'
          ? settingsDocument('bible', {
              translations: [
                {
                  id: DEFAULT_BIBLE_ID,
                  name: '개역개정',
                  lang: 'ko',
                  file: 'fixture.llbible',
                  default: true,
                },
              ],
              recents: [],
            })
          : reader.get(name),
    });
    store.dispatch({
      type: 'slide.show',
      slide: slide({
        ...(source === undefined ? {} : {source}),
        kind: 'bible',
        title: 'Typed reference',
        verse: {translation: DEFAULT_BIBLE_ID, book: 40, chapter: 1, verse: 10},
      }),
    });
    expect(log.info).toHaveBeenCalledExactlyOnceWith(
      'live change',
      expect.objectContaining({
        source: source ?? 'bible',
        title: '마태복음 1:10 개역개정',
      }),
    );
  },
);

it('records the final slide in a batch with the effective direction on each enabled screen', () => {
  const {store, log} = setup();
  store.connectSettings(overlaySettings().reader);
  store.dispatch({type: 'output.set', screenId: MAIN, on: true});
  store.dispatch({type: 'output.set', screenId: CAPTIONS, on: true});
  store.dispatch({
    type: 'live.batch',
    input: 'key',
    commands: [
      {type: 'slide.show', slide: slide()},
      {
        type: 'slide.show',
        slide: slide({
          itemId: 'library',
          source: 'library',
          kind: 'song',
          reverseTransition: {kind: 'push', dir: 'left', sec: 0.4},
        }),
      },
    ],
  });
  expect(log.info).toHaveBeenCalledExactlyOnceWith(
    'live change',
    expect.objectContaining({
      source: 'library',
      input: 'key',
      screens: [
        {screen: 'Main', kind: 'push', dir: 'right', sec: 0.4},
        {screen: 'Captions', kind: 'none', sec: 0},
      ],
    }),
  );
});

it('records direct media and a clear once, and omits file paths and repeated no-ops', () => {
  const {store, log} = setup();
  const command = {type: 'slide.show', slide: slide({kind: 'song'})} as const;
  store.dispatch(command);
  store.dispatch(command);
  store.dispatch({
    type: 'live.batch',
    input: 'remote',
    commands: [
      {type: 'layer.clear', target: 'slide'},
      {
        type: 'media.show',
        media: {mediaId: 'media', loop: false, title: 'C:\\media\\clip.mp4'},
      },
    ],
  });
  store.dispatch({type: 'layer.clear', target: 'all'});
  store.dispatch({type: 'layer.clear', target: 'all'});
  expect(log.info).toHaveBeenCalledTimes(3);
  expect(log.info).toHaveBeenNthCalledWith(
    2,
    'live change',
    expect.objectContaining({
      action: 'show',
      source: 'media',
      input: 'remote',
      title: undefined,
      cleared: ['slide'],
    }),
  );
  expect(log.info).toHaveBeenLastCalledWith(
    'live change',
    expect.objectContaining({
      action: 'clear',
      cleared: ['media'],
    }),
  );
});

it('does not log a change that failed to commit', async () => {
  const {store, log} = setup();
  store.connectOutputPersistence(async () => false);
  await expect(
    store.dispatchCommitted({
      type: 'live.batch',
      commands: [
        {type: 'slide.show', slide: slide()},
        {type: 'output.set', screenId: MAIN, on: true},
      ],
    }),
  ).rejects.toThrow('Could not save');
  expect(log.info).not.toHaveBeenCalled();
});

it('records a clear committed by a remote macro and ignores an empty repeat', () => {
  const {store, log} = setup();
  store.dispatch({type: 'stage.message.set', text: 'Private stage message'});
  store.connectMacros({
    run: (history, _command, context) =>
      context.apply(history, {
        type: 'overlay.clear',
        target: {kind: 'stage-message'},
      }),
  });
  const command = {
    type: 'macro.run',
    macroId: expectSuccess(parseMacroId(overlayUuid(55))),
    input: 'remote',
  } as const;
  store.dispatch(command);
  store.dispatch(command);
  expect(log.info).toHaveBeenCalledExactlyOnceWith('live change', {
    action: 'clear',
    input: 'remote',
    macro: true,
    cleared: ['stage-message'],
    screens: [],
  });
});
