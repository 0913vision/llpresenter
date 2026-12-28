import {shownText} from '@fixtures/core/liveSlide';
import {expect, it} from 'vitest';
import {
  type ClearTarget,
  emptyLiveState,
  layerKinds,
} from '@core/schema/live/live';
import {LiveStore} from '@main/live/store';
import {createMediaId} from '@core/schema/common/ids';

it.each(['layer.clear', 'layer.clear.toggle'] as const)(
  '%s restores a score and its picture together, keeping independent media',
  type => {
    const picture = createMediaId('00000000-0000-4000-8000-000000000601');
    const slide = {
      itemId: 'score',
      position: 0,
      ...shownText('Current'),
      background: {kind: 'media', media: picture} as const,
    };
    for (const variant of ['score', 'chosen', 'song']) {
      const store = new LiveStore(
        {
          ...emptyLiveState(),
          item: {
            id: slide.itemId,
            kind: 'song',
            source: 'service',
            ...(variant === 'song' ? {} : {score: true}),
          },
        },
        {wall: () => 1000, timer: () => 1000},
      );
      store.dispatch({type: 'slide.show', slide});
      if (variant === 'chosen') {
        store.dispatch({
          type: 'media.show',
          media: {mediaId: picture, loop: true},
        });
      }
      const layers = store.state.layers;
      expect(layers.media).not.toBeNull();
      const clear = {type, target: 'slide'} as const;
      store.dispatch(clear);
      expect(store.state.layers.slide).toBeNull();
      expect(store.state.layers.media).toEqual(
        variant === 'score' ? null : layers.media,
      );
      if (variant === 'score') {
        expect(store.state.item?.contentCleared).toBe(true);
        expect(
          store.dispatch({type: 'layer.clear.toggle', target: 'media'}),
        ).toBe(false);
      }
      store.dispatch(type === 'layer.clear' ? {type: 'clear.undo'} : clear);
      expect(store.state.layers).toEqual(layers);
      expect(store.state.item?.contentCleared).toBeUndefined();
      store.dispatch(clear);
      store.dispatch({
        type: 'slide.show',
        slide: {...slide, position: 1, ...shownText('Next', 2)},
      });
      expect(store.state.layers.media?.mediaId).toBe(picture);
      expect(store.state.item?.contentCleared).toBeUndefined();
    }
  },
);

const slide = {itemId: 'fixture', position: 0, ...shownText(['Current'])};
function setup() {
  const initial = emptyLiveState();
  return new LiveStore(
    {
      ...initial,
      layers: {
        media: {mediaId: 'background', loop: true, startedAt: 0},
        slide,
        prop: {propId: 'prop'},
        audio: {mediaId: 'audio'},
        message: {messageId: 'message', text: 'Invented message'},
      },
    },
    {wall: () => 1000, timer: () => 1000},
  );
}

it.each<ClearTarget>(['all', ...layerKinds])(
  'clears and restores %s on successive key presses',
  target => {
    const store = setup();
    const layers = store.state.layers;
    store.dispatch({type: 'layer.clear.toggle', target});
    expect(store.state.clearToggles).toEqual([target]);
    expect(
      target === 'all'
        ? layerKinds.every(kind => store.state.layers[kind] === null)
        : store.state.layers[target] === null,
    ).toBe(true);
    store.dispatch({type: 'layer.clear.toggle', target});
    expect(store.state.layers).toEqual(layers);
    expect(store.state.clearToggles).toEqual([]);
    expect(store.state.canUndo).toBe(false);
  },
);

it('resets every key when a new slide is sent, so the next press clears again', () => {
  const store = setup();
  store.dispatch({type: 'layer.clear.toggle', target: 'slide'});
  store.dispatch({type: 'layer.clear.toggle', target: 'media'});
  const next = {...slide, position: 1, lines: ['New']};
  store.dispatch({type: 'slide.show', slide: next});
  expect(store.state.clearToggles).toEqual([]);
  store.dispatch({type: 'layer.clear.toggle', target: 'slide'});
  expect(store.state.layers.slide).toBeNull();
  store.dispatch({type: 'layer.clear.toggle', target: 'slide'});
  expect(store.state.layers.slide).toEqual(next);
  expect(store.state.layers.media).toBeNull();
});

it('restores only the layers each key cleared when all follows a layer clear', () => {
  const store = setup();
  const layers = store.state.layers;
  store.dispatch({type: 'layer.clear.toggle', target: 'slide'});
  store.dispatch({type: 'layer.clear.toggle', target: 'all'});
  store.dispatch({type: 'layer.clear.toggle', target: 'slide'});
  expect(store.state.layers.slide).toEqual(slide);
  expect(store.state.layers.media).toBeNull();
  store.dispatch({type: 'layer.clear.toggle', target: 'all'});
  expect(store.state.layers).toEqual(layers);
});

it('keeps independent captures bounded to seven while keys repeatedly clear and restore', () => {
  const store = setup();
  for (let index = 0; index < 100; index += 1) {
    for (const target of layerKinds) {
      store.dispatch({type: 'layer.clear.toggle', target});
    }
    expect(store.state.clearToggles?.length).toBeLessThanOrEqual(7);
  }
  expect(store.state.clearToggles).toEqual([]);
});

it('keeps macro clears one-way and clears key captures after the optional undo', () => {
  const store = setup();
  store.dispatch({type: 'layer.clear', target: 'slide'});
  expect(store.dispatch({type: 'layer.clear', target: 'slide'})).toBe(false);
  expect(store.state.clearToggles).toBeUndefined();
  store.dispatch({type: 'clear.undo'});
  store.dispatch({type: 'layer.clear.toggle', target: 'slide'});
  store.dispatch({type: 'clear.undo'});
  expect(store.state.layers.slide).toEqual(slide);
  expect(store.state.clearToggles).toEqual([]);
});

it('new stage text invalidates pending key restores', () => {
  const store = setup();
  store.dispatch({type: 'layer.clear.toggle', target: 'all'});
  store.dispatch({type: 'stage.message.set', text: 'New stage text'});
  expect(store.state.clearToggles).toEqual([]);
  expect(store.dispatch({type: 'layer.clear.toggle', target: 'all'})).toBe(
    true,
  );
  expect(store.state.stageMessage).toBeNull();
  store.dispatch({type: 'layer.clear.toggle', target: 'all'});
  expect(store.state.stageMessage).toBe('New stage text');
  expect(store.state.layers.slide).toBeNull();
});

it('drops saved restore flags when recovery has no in-memory clear captures', () => {
  const store = new LiveStore({...emptyLiveState(), clearToggles: ['slide']});
  expect(store.state.clearToggles).toEqual([]);
  expect(store.dispatch({type: 'layer.clear.toggle', target: 'slide'})).toBe(
    false,
  );
});

it('toggles black without changing the live slide, media, audio or overlays', () => {
  const store = setup();
  const layers = store.state.layers;
  store.dispatch({type: 'black.toggle'});
  expect(store.state.blackScreen).toBe(true);
  expect(store.state.layers).toEqual(layers);
  store.dispatch({type: 'black.toggle'});
  expect(store.state.blackScreen).toBe(false);
  expect(store.state.layers).toEqual(layers);
});

it('removes black when a slide is shown, including the same slide', () => {
  const store = setup();
  const audio = store.state.layers.audio;
  const props = store.state.layers.prop;
  store.dispatch({type: 'black.toggle'});
  store.dispatch({
    type: 'slide.show',
    slide: {...slide, transition: {kind: 'wipe', dir: 'left', sec: 1}},
  });
  expect(store.state.blackScreen).toBe(false);
  expect(store.state.layers.slide?.transitionStartedAt).toBe(1000);
  expect(store.state.layers.audio).toBe(audio);
  expect(store.state.layers.prop).toBe(props);
});

it.each<ClearTarget>(['message', 'all'])(
  'clears and restores a stage-only message with %s',
  target => {
    const store = new LiveStore({
      ...emptyLiveState(),
      stageMessage: 'Stage cue',
    });
    store.dispatch({type: 'layer.clear.toggle', target});
    expect(store.state.stageMessage).toBeNull();
    expect(store.state.clearToggles).toEqual([target]);
    store.dispatch({type: 'layer.clear.toggle', target});
    expect(store.state.stageMessage).toBe('Stage cue');
    expect(store.state.clearToggles).toEqual([]);
    store.dispatch({type: 'layer.clear', target});
    expect(store.state.stageMessage).toBeNull();
    expect(store.dispatch({type: 'layer.clear', target})).toBe(false);
    store.dispatch({type: 'clear.undo'});
    expect(store.state.stageMessage).toBe('Stage cue');
  },
);

it('clears both kinds of messages and restores them together', () => {
  const store = setup();
  const layers = store.state.layers;
  store.dispatch({type: 'stage.message.set', text: 'Stage cue'});
  store.dispatch({type: 'layer.clear.toggle', target: 'slide'});
  expect(store.state.stageMessage).toBe('Stage cue');
  store.dispatch({type: 'layer.clear.toggle', target: 'message'});
  expect(store.state.stageMessage).toBeNull();
  expect(store.state.layers.message).toBeNull();
  store.dispatch({type: 'layer.clear.toggle', target: 'message'});
  expect(store.state.stageMessage).toBe('Stage cue');
  expect(store.state.layers.message).toEqual(layers.message);
  expect(store.state.layers.slide).toBeNull();
});

it('does not restore a cleared stage message over newly sent text', () => {
  const store = new LiveStore({...emptyLiveState(), stageMessage: 'Old cue'});
  store.dispatch({type: 'layer.clear.toggle', target: 'message'});
  store.dispatch({type: 'stage.message.set', text: 'New cue'});
  expect(store.state.canUndo).toBe(false);
  expect(store.state.clearToggles).toEqual([]);
  store.dispatch({type: 'clear.undo'});
  expect(store.state.stageMessage).toBe('New cue');
});
