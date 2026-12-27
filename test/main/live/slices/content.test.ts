import {expect, it} from 'vitest';
import {createMediaId} from '@core/schema/common/ids';
import type {SlideLayer} from '@core/schema/live/live';
import {BUILT_IN_THEME_IDS} from '@core/theme/builtIn/ids';
import {shownText} from '@fixtures/core/liveSlide';
import {LiveStore} from '@main/live/store';

function slide(text: string, number = 1): SlideLayer {
  return {itemId: 'song', position: number - 1, ...shownText(text, number)};
}

function setup() {
  let now = 100;
  const store = new LiveStore(undefined, () => now);
  return {
    store,
    at: (value: number) => {
      now = value;
    },
    shown: () => store.state.layers.slide,
  };
}

it('puts an edit of the live slide on the screens at once, keeping its running transition', () => {
  const {store, at, shown} = setup();
  store.dispatch({
    type: 'slide.show',
    slide: {...slide('주 하나님'), transition: {kind: 'wipe', sec: 4}},
  });
  const started = shown()?.transitionStartedAt;
  expect(started).toBe(100);
  at(900);
  expect(
    store.dispatch({type: 'slide.update', slide: slide('주 하나님 지으신')}),
  ).toBe(true);
  expect(shown()?.texts).toEqual({가사: '주 하나님 지으신'});
  expect(shown()?.transitionStartedAt).toBe(started);
});

it('ignores an edit of a slide that is not live, and an edit that changes nothing', () => {
  const {store, shown} = setup();
  store.dispatch({type: 'slide.show', slide: slide('첫 장', 1)});
  const version = store.state.version;
  expect(
    store.dispatch({type: 'slide.update', slide: slide('다른 장', 2)}),
  ).toBe(false);
  expect(store.dispatch({type: 'slide.update', slide: slide('첫 장', 1)})).toBe(
    false,
  );
  expect(shown()?.texts).toEqual({가사: '첫 장'});
  expect(store.state.version).toBe(version);
});

it('keeps an edit of the live slide when a clear made before it is undone', () => {
  const {store, shown} = setup();
  store.dispatch({type: 'slide.show', slide: slide('옛 가사')});
  store.dispatch({type: 'media.show', media: {mediaId: 'clip', loop: true}});
  store.dispatch({type: 'layer.clear', target: 'media'});
  store.dispatch({type: 'slide.update', slide: slide('고친 가사')});
  store.dispatch({type: 'clear.undo'});
  expect(store.state.layers.media?.mediaId).toBe('clip');
  expect(shown()?.texts).toEqual({가사: '고친 가사'});
});

it('changes the background with an edit that changes the theme of the live slide', () => {
  const {store, shown} = setup();
  store.dispatch({type: 'slide.show', slide: slide('가사')});
  store.dispatch({
    type: 'slide.update',
    slide: {...slide('가사'), theme: BUILT_IN_THEME_IDS.scripture},
  });
  expect(shown()?.theme).toBe(BUILT_IN_THEME_IDS.scripture);
});

it('turns the black screen on and off, and a slide shown turns it off', () => {
  const {store} = setup();
  store.dispatch({type: 'black.toggle'});
  expect(store.state.blackScreen).toBe(true);
  store.dispatch({type: 'black.toggle'});
  expect(store.state.blackScreen).toBe(false);
  store.dispatch({type: 'black.toggle'});
  store.dispatch({type: 'slide.show', slide: slide('가사')});
  expect(store.state.blackScreen).toBe(false);
});

it('shows a slide again at once, without its transition, while that transition runs', () => {
  const {store, at, shown} = setup();
  const wiped = {...slide('가사'), transition: {kind: 'wipe', sec: 4}} as const;
  store.dispatch({type: 'slide.show', slide: wiped});
  expect(shown()?.transitionStartedAt).toBe(100);
  at(500);
  store.dispatch({type: 'slide.show', slide: wiped});
  expect(shown()?.transitionStartedAt).toBeUndefined();
});

it('records only a move to a different slide and keeps its dispatch origin', () => {
  const {store} = setup();
  const first = slide('First');
  const second = slide('Second', 2);
  store.dispatch({type: 'slide.show', slide: first, origin: 'grid-click'});
  const click = store.state.slideMove;
  expect(click).toMatchObject({
    origin: 'grid-click',
    from: null,
    to: {slideId: first.slideId},
  });
  store.dispatch({type: 'layer.clear.toggle', target: 'all'});
  expect(store.state.layers.slide).toBeNull();
  expect(store.state.slideMove).toEqual(click);
  store.dispatch({type: 'layer.clear.toggle', target: 'all'});
  expect(store.state.layers.slide?.slideId).toBe(first.slideId);
  store.dispatch({type: 'black.toggle'});
  store.dispatch({type: 'slide.update', slide: slide('Edited')});
  store.dispatch({type: 'slide.show', slide: first});
  expect(store.state.slideMove).toEqual(click);
  store.dispatch({type: 'slide.show', slide: second});
  expect(store.state.slideMove).toEqual({
    version: store.state.version,
    origin: 'navigation',
    from: {itemId: first.itemId, slideId: first.slideId, position: 0},
    to: {itemId: second.itemId, slideId: second.slideId, position: 1},
  });
});

const video = createMediaId('00000000-0000-4000-8000-000000000123');

it.each([
  ['media', undefined, false],
  ['media', true, true],
  ['media', false, false],
  ['song', undefined, true],
  ['song', false, false],
  ['song', true, true],
] as const)(
  'uses the end behavior of %s with loop %s',
  (kind, loop, expected) => {
    const {store} = setup();
    store.connectAudioMedia(() => ({
      format: 'llmedia',
      schemaVersion: 1,
      items: [
        {
          id: video,
          name: 'Video',
          kind: 'video',
          file: 'video.mp4',
          size: 1,
          props: {end: 'stop'},
        },
      ],
      playlists: [],
      audioPlaylists: [],
    }));
    store.dispatch({
      type: 'slide.show',
      slide: {
        ...slide('Video'),
        kind,
        background: {
          kind: 'media',
          media: video,
          ...(loop === undefined ? {} : {loop}),
        },
      },
    });
    expect(store.state.layers.media?.loop).toBe(expected);
  },
);

it('changes the loop of a playing order item at its current position', () => {
  const {store, at} = setup();
  store.connectAudioMedia(() => ({
    format: 'llmedia',
    schemaVersion: 1,
    items: [
      {
        id: video,
        name: 'Video',
        kind: 'video',
        file: 'video.mp4',
        size: 1,
        duration: 10,
      },
    ],
    playlists: [],
    audioPlaylists: [],
  }));
  const incoming = {
    ...slide('Video'),
    kind: 'media' as const,
    background: {
      kind: 'media' as const,
      media: video,
      loop: true,
      autoplay: true,
    },
  };
  store.dispatch({type: 'slide.show', slide: incoming});
  at(12_100);
  store.dispatch({
    type: 'slide.update',
    slide: {...incoming, background: {...incoming.background, loop: false}},
  });
  expect(store.state.layers.media).toMatchObject({
    mediaId: video,
    loop: false,
    positionSeconds: 2,
    startedAt: 12_100,
  });
  at(13_100);
  store.dispatch({type: 'slide.update', slide: incoming});
  expect(store.state.layers.media).toMatchObject({
    mediaId: video,
    loop: true,
    positionSeconds: 3,
    startedAt: 13_100,
  });
});

it('waits at the start on every activation and controls the shared clock', () => {
  const {store, at} = setup();
  store.connectAudioMedia(() => ({
    format: 'llmedia',
    schemaVersion: 1,
    items: [
      {
        id: video,
        name: 'Video',
        kind: 'video',
        file: 'video.mp4',
        size: 1,
        duration: 60,
      },
    ],
    playlists: [],
    audioPlaylists: [],
  }));
  const incoming = {
    ...slide('Video'),
    kind: 'media' as const,
    background: {kind: 'media' as const, media: video},
  };
  for (const type of ['media.play', 'media.pause', 'media.restart'] as const) {
    expect(store.dispatch({type})).toBe(false);
  }
  expect(store.dispatch({type: 'media.seek', seconds: 4})).toBe(false);
  store.dispatch({type: 'slide.show', slide: incoming});
  at(5100);
  expect(store.mediaProgress()?.positionSeconds).toBe(0);
  store.dispatch({type: 'media.play'});
  at(17100);
  store.dispatch({type: 'media.pause'});
  at(19100);
  expect(store.mediaProgress()?.positionSeconds).toBe(12);
  store.dispatch({type: 'media.seek', seconds: 40});
  expect(store.mediaProgress()?.positionSeconds).toBe(40);
  store.dispatch({type: 'media.play'});
  at(20100);
  expect(store.mediaProgress()?.positionSeconds).toBe(41);
  store.dispatch({type: 'slide.show', slide: {...incoming, itemId: 'other'}});
  expect(store.state.layers.media).toMatchObject({
    paused: true,
    positionSeconds: 0,
  });
  store.dispatch({type: 'media.play'});
  at(100_000);
  expect(store.mediaProgress()?.positionSeconds).toBe(60);
  store.dispatch({type: 'media.play'});
  expect(store.mediaProgress()?.positionSeconds).toBe(0);
  store.dispatch({type: 'media.pause'});
  store.dispatch({type: 'media.seek', seconds: 100});
  expect(store.mediaProgress()?.positionSeconds).toBe(60);
  store.dispatch({type: 'media.restart'});
  expect(store.state.layers.media).toMatchObject({
    paused: true,
    positionSeconds: 0,
  });
});
