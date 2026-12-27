import {describe, expect, it} from 'vitest';
import {
  emptyLiveState,
  isAnyOutputOn,
  isServiceOnScreen,
} from '@core/schema/live/live';
import {createMediaId} from '@core/schema/common/ids';
import {overlayUuid} from '@fixtures/core/overlays';
import {shownText} from '@fixtures/core/liveSlide';
import {themeOutput} from '@fixtures/core/themeOutput';
import {MAIN_SCREEN, STAGE_SCREEN} from '@fixtures/core/screenIds';

describe('isAnyOutputOn', () => {
  it('is true only while a screen output is on', () => {
    const state = emptyLiveState();

    expect(isAnyOutputOn(state)).toBe(false);
    expect(isAnyOutputOn({...state, outputs: {[MAIN_SCREEN]: false}})).toBe(
      false,
    );
    expect(
      isAnyOutputOn({
        ...state,
        outputs: {[MAIN_SCREEN]: false, [STAGE_SCREEN]: true},
      }),
    ).toBe(true);
  });
});

describe('isServiceOnScreen', () => {
  const state = {...emptyLiveState(), outputs: {[MAIN_SCREEN]: true}};
  const slide = {itemId: 'song', position: 0, ...shownText('Verse')};
  const mediaId = createMediaId(overlayUuid(40));
  const media = {mediaId, loop: true, startedAt: 0};

  it('allows empty outputs, props and messages', () => {
    expect(isServiceOnScreen(state)).toBe(false);
    for (const layer of [
      {prop: {propId: 'prop'}},
      {message: {messageId: 'message', text: 'Notice'}},
    ]) {
      expect(
        isServiceOnScreen({...state, layers: {...state.layers, ...layer}}),
      ).toBe(false);
    }
  });

  it('distinguishes a standby background from the same video put on output', () => {
    const standby = {
      ...state,
      themeOutput: themeOutput(undefined, {
        background: {kind: 'media', media: mediaId},
      }),
      layers: {...state.layers, media},
    };
    expect(isServiceOnScreen(standby)).toBe(false);
    expect(
      isServiceOnScreen({
        ...standby,
        layers: {...standby.layers, media: {...media, chosen: true}},
      }),
    ).toBe(true);
  });

  it('counts a slide or video only with an enabled output', () => {
    for (const layer of [{slide}, {media}]) {
      const shown = {...state, layers: {...state.layers, ...layer}};
      expect(isServiceOnScreen(shown)).toBe(true);
      expect(
        isServiceOnScreen({...shown, outputs: {[MAIN_SCREEN]: false}}),
      ).toBe(false);
    }
  });
});
