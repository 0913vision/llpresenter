import {expect, it, vi} from 'vitest';
import type {LiveCommand} from '@core/schema/live/liveCommand';
import {
  emptyLayers,
  emptyLiveState,
  type LiveLayers,
  type SlideLayer,
} from '@core/schema/live/live';
import {backgroundAudible, liveOverlay} from '@core/live/overlays';
import {
  createItemOverlayId,
  createMediaId,
  createServiceItemId,
  createThemeId,
} from '@core/schema/common/ids';
import type {LiveItem} from '@core/schema/live/liveTheme';
import {defaultPreferences} from '@core/schema/app/preferences';
import type {SettingsReader} from '@core/schema/app/settingsReader';
import type {Themes} from '@core/schema/screens/themes';
import {BUILT_IN_THEME_IDS, MEDIA_THEME_IDS} from '@core/theme/builtIn/ids';
import {LiveStore} from '@main/live/store';
import {ThemeRuntime} from '@main/live/item/themeRuntime';
import {settingsDocument} from '@fixtures/core/settingsDocument';
import {shownText} from '@fixtures/core/liveSlide';
import {
  THEME_MAIN,
  themes,
  themeScreens,
  themeWithPicture,
} from '@fixtures/core/themeOutput';

const ITEM = createServiceItemId('00000000-0000-4000-8000-000000000201');
const GONE = createThemeId('00000000-0000-4000-8000-000000000999');
const PICTURE = createMediaId('00000000-0000-4000-8000-000000000601');

function overlay(from: number, to: number) {
  return {
    id: createItemOverlayId('00000000-0000-4000-8000-000000000301'),
    name: 'Invented overlay',
    from,
    to,
    screens: [THEME_MAIN],
    content: {text: 'Invented text'},
  };
}

function setup(
  overlays?: LiveItem['overlays'],
  layers: Partial<LiveLayers> = {},
) {
  let file: Themes = themes();
  let revision = 1;
  let service: LiveItem = {
    id: ITEM,
    kind: 'song',
    source: 'service',
    title: 'Invented song',
    ...(overlays === undefined ? {} : {overlays}),
  };
  const settings: Pick<SettingsReader, 'get'> = {
    get: name => {
      if (name === 'themes') return settingsDocument('themes', file, revision);
      if (name === 'screens') {
        return settingsDocument('screens', {screens: themeScreens});
      }
      throw new Error(`Unexpected settings: ${name}`);
    },
  };
  const onMissingTheme = vi.fn();
  let now = 1000;
  const store = new LiveStore(
    {...emptyLiveState(), layers: {...emptyLayers(), ...layers}},
    () => now,
  );
  store.connectThemes(
    new ThemeRuntime({
      settings,
      item: id => (id === ITEM ? service : undefined),
      onError: vi.fn(),
      onMissingTheme,
    }),
  );
  store.connectSettings({
    ...settings,
    preferences: () => defaultPreferences,
    subscribe: () => () => undefined,
  });
  store.connectMacros({run: history => history});
  const dispatch = (command: LiveCommand): void => {
    store.dispatch(command);
  };
  return {
    store,
    dispatch,
    onMissingTheme,
    slide: (position = 0, more: Partial<SlideLayer> = {}) =>
      dispatch({
        type: 'slide.show',
        slide: {
          itemId: ITEM,
          position,
          ...shownText('가사', position + 1),
          ...more,
        },
      }),
    theme: () => store.state.themeOutput?.theme.id,
    save: (next: Partial<LiveItem>) => {
      service = {...service, ...next};
    },
    advance: (ms: number) => {
      now += ms;
    },
    edit: (change: (themes: Themes) => Themes) => {
      file = change(file);
      revision += 1;
      dispatch({type: 'themes.refresh'});
    },
  };
}

it('shows 대기 화면 with nothing live, and the theme of the live slide', () => {
  const {dispatch, slide, theme} = setup();
  dispatch({type: 'themes.refresh'});
  expect(theme()).toBe(BUILT_IN_THEME_IDS.standby);
  slide();
  expect(theme()).toBe(BUILT_IN_THEME_IDS.lyrics);
  slide(1, {theme: BUILT_IN_THEME_IDS.title});
  expect(theme()).toBe(BUILT_IN_THEME_IDS.title);
});

it('puts the own background of a slide before the one of its theme', () => {
  const {store, slide} = setup();
  slide(0, {theme: BUILT_IN_THEME_IDS.title});
  expect(store.state.themeOutput?.background.kind).toBe('gradient');
  slide(1, {
    theme: BUILT_IN_THEME_IDS.title,
    background: {kind: 'media', media: PICTURE},
  });
  expect(store.state.themeOutput?.background).toEqual({
    kind: 'media',
    media: PICTURE,
  });
});

it('draws a slide whose theme is gone with one that has its boxes, and says so once', () => {
  const {store, slide, theme, onMissingTheme} = setup();
  slide(0, {theme: GONE});
  expect(theme()).toBe(BUILT_IN_THEME_IDS.lyrics);
  expect(store.state.themeOutput?.missing).toEqual([GONE]);
  slide(1, {theme: GONE});
  expect(onMissingTheme).toHaveBeenCalledExactlyOnceWith(GONE);
});

it('follows an edit of the live theme and the colors of the screens', () => {
  const {store, slide, edit} = setup();
  slide();
  const before = store.state.themeOutput;
  edit(file => ({
    ...file,
    themes: file.themes.map(theme =>
      theme.id === BUILT_IN_THEME_IDS.lyrics
        ? {...theme, name: '바뀐 테마'}
        : theme,
    ),
  }));
  expect(store.state.themeOutput?.theme.name).toBe('바뀐 테마');
  expect(store.state.themeOutput?.revision).toBe(2);
  expect(store.state.themeOutput?.emptyColors).toEqual(before?.emptyColors);
  expect(before?.emptyColors[THEME_MAIN]).toBe('#123456');
});

it('keeps the theme of what is left after a clear, and 대기 화면 after the item stops', () => {
  const {store, dispatch, slide, theme} = setup();
  slide(0, {theme: BUILT_IN_THEME_IDS.title});
  dispatch({type: 'layer.clear', target: 'all'});
  expect(theme()).toBe(BUILT_IN_THEME_IDS.title);
  expect(store.state.item?.contentCleared).toBe(true);
  dispatch({type: 'clear.undo'});
  expect(store.state.item?.contentCleared).toBeUndefined();
  dispatch({type: 'item.stop'});
  expect(theme()).toBe(BUILT_IN_THEME_IDS.standby);
  expect(store.state.item).toBeNull();
});

it.each(['item.restore', 'clear.undo'] as const)(
  'brings a stopped item back through %s with its theme and its clocks',
  type => {
    const {store, dispatch, slide, theme, advance} = setup([overlay(1, 2)], {
      media: {mediaId: 'background', loop: true, startedAt: 500},
      prop: {propId: 'prop'},
    });
    slide(0, {theme: BUILT_IN_THEME_IDS.title});
    const {layers} = store.state;
    dispatch({type: 'item.stop'});
    expect(store.state.canRestoreItem).toBe(true);
    expect(store.state.layers.slide).toBeNull();
    expect(store.state.layers.prop).toBe(layers.prop);
    advance(1000);
    dispatch({type});
    expect(store.state.canRestoreItem).toBe(false);
    expect(store.state.item?.id).toBe(ITEM);
    expect(store.state.layers.slide).toBe(layers.slide);
    expect(theme()).toBe(BUILT_IN_THEME_IDS.title);
    expect(store.state.item?.overlayStartedAt).toBe(2000);
  },
);

it.each(['item', 'slide', 'media'] as const)(
  'forgets a stopped item when a new %s comes',
  kind => {
    const {store, dispatch, slide} = setup();
    slide();
    dispatch({type: 'item.stop'});
    if (kind === 'item') dispatch({type: 'item.start', itemId: ITEM});
    else if (kind === 'slide') slide();
    else {
      dispatch({type: 'media.show', media: {mediaId: 'new', loop: false}});
    }
    expect(store.state.canRestoreItem).toBe(false);
  },
);

it('stops the item and brings it back on each 대기 화면 press from where main has it, so quick presses all count', () => {
  const {store, dispatch, slide, theme} = setup();
  slide();
  const {layers} = store.state;
  const items = Array.from({length: 3}, () => {
    dispatch({type: 'item.toggle'});
    return store.state.item?.id ?? null;
  });
  expect(items).toEqual([null, ITEM, null]);
  expect(theme()).toBe(BUILT_IN_THEME_IDS.standby);
  dispatch({type: 'item.toggle'});
  expect(store.state.layers.slide).toBe(layers.slide);
});

it('takes a test pattern down on a 대기 화면 press before it brings a stopped item back', () => {
  const {store, dispatch, slide} = setup();
  slide();
  dispatch({type: 'item.stop'});
  dispatch({type: 'screen.testPattern.set', screenId: THEME_MAIN, on: true});
  expect(store.state.testPatterns).toEqual([THEME_MAIN]);
  dispatch({type: 'item.toggle'});
  expect(store.state.testPatterns ?? []).toEqual([]);
  expect(store.state.item).toBeNull();
});

it('does nothing on a 대기 화면 press with no item live and none to bring back', () => {
  const {store, dispatch} = setup();
  const before = store.state;
  dispatch({type: 'item.toggle'});
  expect(store.state).toBe(before);
});

it('reads the item again on each slide, so an overlay added meanwhile shows', () => {
  const {store, slide, save} = setup();
  slide(0);
  const startedAt = store.state.item?.startedAt;
  save({overlays: [overlay(2, 2)]});
  slide(1);
  expect(store.state.item?.startedAt).toBe(startedAt);
  expect(liveOverlay(store.state.item, THEME_MAIN)?.id).toBe(overlay(2, 2).id);
});

it('runs one overlay on through its range and starts it again on the way back', () => {
  const {store, dispatch, slide, advance} = setup([overlay(1, 2)]);
  slide(0);
  advance(500);
  slide(1);
  expect(store.state.item?.overlayStartedAt).toBe(1000);
  dispatch({type: 'layer.clear', target: 'all'});
  advance(1000);
  dispatch({type: 'clear.undo'});
  expect(store.state.item?.overlayStartedAt).toBe(2000);
  slide(2);
  advance(500);
  slide(0);
  expect(store.state.item?.overlayStartedAt).toBe(3000);
});

it('names an item that is not in the service by its slide', () => {
  const {store, dispatch} = setup();
  dispatch({
    type: 'slide.show',
    slide: {
      itemId: 'bible:invented',
      position: 0,
      kind: 'bible',
      title: '창세기 1:1',
      ...shownText('가'),
    },
  });
  expect(store.state.item).toMatchObject({
    kind: 'bible',
    source: 'external',
    title: '창세기 1:1',
  });
});

it('draws media the operator chose with the theme for media', () => {
  const {dispatch, theme} = setup();
  dispatch({
    type: 'media.show',
    media: {mediaId: PICTURE, loop: false, title: '영상'},
  });
  expect(theme()).toBe(BUILT_IN_THEME_IDS.media);
});

it('clears the theme background, restores it, and keeps it cleared within the item', () => {
  const {store, slide, dispatch} = setup();
  slide(0, {theme: BUILT_IN_THEME_IDS.sermonTitle});
  const media = store.state.layers.media;
  expect(media).not.toBeNull();
  dispatch({type: 'layer.clear.toggle', target: 'media'});
  expect(store.state.layers.media).toBeNull();
  expect(store.state.layers.slide).not.toBeNull();
  dispatch({type: 'clear.undo'});
  expect(store.state.layers.media).toEqual(media);
  dispatch({type: 'layer.clear', target: 'media'});
  slide(1, {theme: BUILT_IN_THEME_IDS.sermonTitle});
  expect(store.state.layers.media).toBeNull();
  slide(2, {background: {kind: 'media', media: PICTURE}});
  expect(store.state.layers.media?.mediaId).toBe(PICTURE);
});

it.each(['media', 'all', 'standby'] as const)(
  'ends opted-in background sound on %s',
  target => {
    const {store, dispatch, slide} = setup();
    const background = {kind: 'media', media: PICTURE, sound: true} as const;
    const audible = () =>
      backgroundAudible({...store.state, outputs: {[THEME_MAIN]: true}});
    slide(0, {background});
    const startedAt = store.state.layers.media?.startedAt;
    expect(audible()).toBe(true);
    slide(1, {background});
    expect(store.state.layers.media?.startedAt).toBe(startedAt);
    expect(audible()).toBe(true);
    if (target === 'standby') dispatch({type: 'item.stop'});
    else dispatch({type: 'layer.clear', target});
    expect(audible()).toBe(false);
    if (target === 'media') {
      slide(2, {background});
      expect(audible()).toBe(false);
    }
  },
);

it('clears and restores the standby theme background through the media layer', () => {
  const {store, dispatch, slide} = setup();
  dispatch({type: 'themes.refresh'});
  const standby = store.state.layers.media;
  expect(standby).not.toBeNull();
  dispatch({type: 'layer.clear.toggle', target: 'media'});
  expect(store.state.layers.media).toBeNull();
  dispatch({type: 'themes.refresh'});
  expect(store.state.layers.media).toBeNull();
  dispatch({type: 'layer.clear.toggle', target: 'media'});
  expect(store.state.layers.media).toEqual(standby);
  slide(0, {theme: BUILT_IN_THEME_IDS.sermonTitle});
  const item = store.state.layers.media;
  dispatch({type: 'layer.clear', target: 'all'});
  expect(store.state.layers.media).toBeNull();
  dispatch({type: 'clear.undo'});
  expect(store.state.layers.media).toEqual(item);
  dispatch({type: 'item.stop'});
  expect(store.state.layers.media?.mediaId).toBe(standby?.mediaId);
  dispatch({type: 'item.restore'});
  expect(store.state.layers.media?.mediaId).toBe(item?.mediaId);
});

it('shows the same theme background again on another item or an explicit media choice', () => {
  const {store, slide, dispatch} = setup();
  slide(0, {theme: BUILT_IN_THEME_IDS.sermonTitle});
  const media = store.state.layers.media;
  if (media === null) throw new Error('Missing theme background');
  dispatch({type: 'layer.clear', target: 'media'});
  dispatch({type: 'media.show', media: {mediaId: media.mediaId, loop: true}});
  expect(store.state.layers.media?.mediaId).toBe(media.mediaId);
  dispatch({type: 'layer.clear', target: 'all'});
  slide(1, {theme: BUILT_IN_THEME_IDS.sermonTitle});
  expect(store.state.layers.media).toBeNull();
  expect(store.state.layers.slide).not.toBeNull();
  dispatch({
    type: 'slide.show',
    slide: {
      itemId: 'another-item',
      position: 0,
      ...shownText('Another item'),
      theme: BUILT_IN_THEME_IDS.sermonTitle,
    },
  });
  expect(store.state.layers.media?.mediaId).toBe(media.mediaId);
});

it('clears an imported picture slide and displays the next picture in the blank item', () => {
  const {store, slide, dispatch, save} = setup();
  save({kind: 'blank'});
  const nextPicture = createMediaId('00000000-0000-4000-8000-000000000602');
  slide(0, {
    theme: BUILT_IN_THEME_IDS.picture,
    texts: {},
    background: {kind: 'media', media: PICTURE},
  });
  expect(store.state.layers.media?.mediaId).toBe(PICTURE);
  dispatch({type: 'layer.clear.toggle', target: 'media'});
  expect(store.state.layers.media).toBeNull();
  expect(store.state.layers.slide?.position).toBe(0);
  slide(1, {
    theme: BUILT_IN_THEME_IDS.picture,
    texts: {},
    background: {kind: 'media', media: nextPicture},
  });
  expect(store.state.layers.media?.mediaId).toBe(nextPicture);
  expect(store.state.clearToggles).not.toContain('media');
});

function setupPictureTheme() {
  const view = setup();
  const theme = themeWithPicture();
  view.edit(file => ({
    ...file,
    themes: file.themes.map(entry => (entry.id === theme.id ? theme : entry)),
  }));
  view.slide(0, {theme: theme.id});
  return view;
}

it('clears theme pictures even without background media and restores them from a media toggle', () => {
  const {store, dispatch, slide} = setupPictureTheme();
  expect(store.state.layers.media).toBeNull();
  const first = store.state.layers.slide;
  dispatch({type: 'layer.clear.toggle', target: 'media'});
  expect(store.state.themePicturesCleared).toBe(true);
  expect(store.state.layers.slide).toBe(first);
  slide(1, {theme: BUILT_IN_THEME_IDS.blank});
  expect(store.state.themePicturesCleared).toBe(true);
  expect(store.state.clearToggles).toContain('media');
  dispatch({type: 'layer.clear.toggle', target: 'media'});
  expect(store.state.themePicturesCleared).toBe(false);
  expect(store.state.layers.slide?.position).toBe(1);
});

it('keeps theme pictures cleared on a slide and restores them together with background media', () => {
  const {store, dispatch, slide} = setupPictureTheme();
  const background = {kind: 'media', media: PICTURE} as const;
  slide(1, {theme: BUILT_IN_THEME_IDS.blank, background});
  dispatch({
    type: 'layer.clear',
    target: 'media',
    transition: {fade: true, durationMs: 500},
  });
  expect(store.state.layers.media).toBeNull();
  expect(store.state.themePicturesCleared).toBe(true);
  expect(store.state.clearEffects?.map(effect => effect.target)).toContainEqual(
    {kind: 'theme-pictures'},
  );
  slide(2, {theme: BUILT_IN_THEME_IDS.blank, background});
  expect(store.state.themePicturesCleared).toBe(true);
  dispatch({type: 'clear.undo'});
  expect(store.state.themePicturesCleared).toBe(false);
  expect(store.state.layers.media?.mediaId).toBe(PICTURE);
  expect(store.state.layers.slide?.position).toBe(2);
  expect(
    store.state.clearEffects?.some(
      effect => effect.target.kind === 'theme-pictures',
    ),
  ).toBe(false);
});

it('restores theme pictures on a different background or a different item', () => {
  const {store, dispatch, slide} = setupPictureTheme();
  dispatch({type: 'layer.clear', target: 'media'});
  slide(1, {
    theme: BUILT_IN_THEME_IDS.blank,
    background: {kind: 'media', media: PICTURE},
  });
  expect(store.state.themePicturesCleared).toBe(false);
  dispatch({type: 'layer.clear', target: 'media'});
  dispatch({
    type: 'slide.show',
    slide: {
      itemId: 'new-item',
      position: 0,
      ...shownText('New item'),
      theme: BUILT_IN_THEME_IDS.blank,
      background: {kind: 'media', media: PICTURE},
    },
  });
  expect(store.state.themePicturesCleared).toBe(false);
  expect(store.state.layers.media?.mediaId).toBe(PICTURE);
});

it('restores a picture cleared by all, without restoring one that media already cleared', () => {
  const {store, dispatch} = setupPictureTheme();
  dispatch({type: 'layer.clear.toggle', target: 'all'});
  expect(store.state.themePicturesCleared).toBe(true);
  dispatch({type: 'layer.clear.toggle', target: 'all'});
  expect(store.state.themePicturesCleared).toBe(false);
  dispatch({type: 'layer.clear.toggle', target: 'media'});
  dispatch({type: 'layer.clear', target: 'all'});
  dispatch({type: 'clear.undo'});
  expect(store.state.themePicturesCleared).toBe(true);
});

it('keeps messages and slide content on media clear and shows pictures when a background is chosen', () => {
  const {store, dispatch, slide} = setupPictureTheme();
  dispatch({
    type: 'message.show',
    message: {messageId: 'notice', text: 'Live notice'},
  });
  const prior = store.state.layers;
  dispatch({type: 'layer.clear', target: 'media'});
  expect(store.state.layers.message).toEqual(prior.message);
  expect(store.state.layers.slide).toEqual(prior.slide);
  expect(store.state.themePicturesCleared).toBe(true);
  dispatch({type: 'media.show', media: {mediaId: PICTURE, loop: true}});
  expect(store.state.themePicturesCleared).toBe(false);
  expect(store.state.layers.media?.mediaId).toBe(PICTURE);
  expect(store.state.layers.message).toEqual(prior.message);
  slide(1, {theme: BUILT_IN_THEME_IDS.blank});
  expect(store.state.themePicturesCleared).toBe(false);
});

it('keeps the live media clock when its screen theme changes', () => {
  const {store, save, slide, advance, dispatch, theme} = setup();
  save({kind: 'media'});
  slide(0, {
    kind: 'media',
    theme: MEDIA_THEME_IDS.audienceStage,
    background: {kind: 'media', media: PICTURE, loop: false},
  });
  const original = store.state.layers.media;
  const shown = store.state.layers.slide;
  if (shown === null || original === null) {
    throw new Error('No media on output');
  }
  advance(5000);
  for (const id of [MEDIA_THEME_IDS.broadcast, MEDIA_THEME_IDS.stage]) {
    dispatch({type: 'slide.update', slide: {...shown, theme: id}});
    expect(theme()).toBe(id);
    expect(store.state.layers.media).toEqual(original);
  }
});
