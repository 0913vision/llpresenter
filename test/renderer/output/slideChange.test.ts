import {describe, expect, it} from 'vitest';
import {emptyLiveState, type LiveState} from '@core/schema/live/live';
import {shownText} from '@fixtures/core/liveSlide';
import {themeScreens, themeOutput} from '@fixtures/core/themeOutput';
import {slideChangeOf, slideMoved} from '@renderer/output/slideChange';
import {CUT} from '@renderer/output/slideSwitch';

const SCREEN = 'screen-1';
const WIPE = {kind: 'wipe', dir: 'left', sec: 1} as const;

function live(
  number: number | null,
  more: {
    readonly on?: boolean;
    readonly black?: boolean;
    readonly started?: boolean;
  } = {},
): LiveState {
  const empty = emptyLiveState();
  return {
    ...empty,
    outputs: {[SCREEN]: more.on ?? true},
    blackScreen: more.black ?? false,
    layers: {
      ...empty.layers,
      slide:
        number === null
          ? null
          : {
              ...shownText(`가사 ${number}`, number),
              itemId: 'item',
              position: number,
              transition: WIPE,
              ...(more.started === false ? {} : {transitionStartedAt: 1}),
            },
    },
  };
}

const audience = {id: SCREEN, kind: 'audience', on: true, revealing: false};

describe('slideChangeOf', () => {
  it.each(['audience', 'stage', 'broadcast'])(
    'restores lyrics and a cleared background together on %s',
    kind => {
      const item = {id: 'item', kind: 'song', source: 'service'} as const;
      const cleared = {...live(null), item: {...item, contentCleared: true}};
      const restored = {...live(1, {started: false}), item};
      const withBackground: LiveState = {
        ...restored,
        layers: {
          ...restored.layers,
          media: {mediaId: 'picture', loop: true, startedAt: 1},
        },
      };
      const screen = {...audience, kind};
      expect(slideChangeOf(cleared, withBackground, screen)).toEqual({
        kind: 'change',
        effect: CUT,
      });
      expect(
        slideChangeOf(cleared, withBackground, {
          ...screen,
          decodedBackground: 'picture',
        }),
      ).toEqual({kind: 'draw', end: true});
      expect(slideChangeOf(cleared, restored, screen)).toEqual({
        kind: 'draw',
        end: true,
      });
    },
  );

  it('moves 회중 to another slide through its transition', () => {
    expect(slideChangeOf(live(1), live(2), audience)).toEqual({
      kind: 'change',
      effect: WIPE,
    });
  });

  it('cuts every screen out of sight when a picture takes the place of the slide', () => {
    const picture = (state: LiveState, mediaId: string): LiveState => ({
      ...state,
      layers: {
        ...state.layers,
        media: {mediaId, loop: false, chosen: true, startedAt: 1},
      },
    });
    const taken = picture(live(null), 'picture');
    for (const kind of ['audience', 'stage', 'broadcast']) {
      expect(slideChangeOf(live(2), taken, {...audience, kind})).toEqual({
        kind: 'change',
        effect: CUT,
      });
    }
    expect(
      slideChangeOf(live(2), taken, {...audience, revealing: true}),
    ).toEqual({kind: 'draw', end: true});
    expect(slideChangeOf(live(2), live(null), audience)).toEqual({
      kind: 'draw',
      end: true,
    });
    expect(slideChangeOf(picture(live(2), 'picture'), taken, audience)).toEqual(
      {kind: 'draw', end: true},
    );
  });

  it('draws 무대 at once, ending what still runs', () => {
    expect(
      slideChangeOf(live(1), live(2), {...audience, kind: 'stage'}),
    ).toEqual({kind: 'draw', end: true});
  });

  it('draws at once while the screen waits to be revealed or is off', () => {
    expect(
      slideChangeOf(live(1), live(2), {...audience, revealing: true}),
    ).toEqual({kind: 'draw', end: true});
    expect(slideChangeOf(live(1), live(2), {...audience, on: false})).toEqual({
      kind: 'draw',
      end: true,
    });
  });

  it('brings 회중 back from black through the transition', () => {
    expect(slideChangeOf(live(1, {black: true}), live(1), audience)).toEqual({
      kind: 'change',
      effect: WIPE,
    });
  });

  it('ends a transition when the same slide comes back without one', () => {
    expect(slideChangeOf(live(1), live(1, {started: false}), audience)).toEqual(
      {kind: 'draw', end: true},
    );
  });

  it('keeps a running transition when nothing about the slide changed', () => {
    expect(slideChangeOf(live(1), live(1), audience)).toEqual({
      kind: 'draw',
      end: false,
    });
  });

  it('cuts every screen out of sight to 대기 화면 on its own background', () => {
    const before: LiveState = {...live(2), themeOutput: themeOutput()};
    const standby: LiveState = {
      ...live(null),
      themeOutput: themeOutput(undefined, {
        background: {kind: 'color', color: '#203040'},
      }),
    };
    for (const kind of ['audience', 'stage', 'broadcast']) {
      expect(slideChangeOf(before, standby, {...audience, kind})).toEqual({
        kind: 'change',
        effect: CUT,
      });
    }
    expect(
      slideChangeOf(before, standby, {...audience, revealing: true}),
    ).toEqual({kind: 'draw', end: true});
    expect(
      slideChangeOf(
        before,
        {...live(null), themeOutput: themeOutput()},
        audience,
      ),
    ).toEqual({kind: 'draw', end: true});
    // NOTE(0913vision): A clear of everything keeps the 테마, so its fade draws at once.
    const withVideo: LiveState = {
      ...before,
      layers: {
        ...before.layers,
        media: {mediaId: 'video', loop: true, chosen: true, startedAt: 1},
      },
    };
    expect(
      slideChangeOf(
        withVideo,
        {...live(null), themeOutput: themeOutput()},
        audience,
      ),
    ).toEqual({kind: 'draw', end: true});
  });

  it('cuts any screen to a slide on another background', () => {
    const before = live(1);
    const after: LiveState = {
      ...live(2, {started: false}),
      themeOutput: themeOutput(),
    };
    expect(slideChangeOf(before, after, {...audience, kind: 'stage'})).toEqual({
      kind: 'change',
      effect: CUT,
    });
  });
});

it('tells whether the live slide is another one', () => {
  expect(slideMoved(live(1), live(1))).toBe(false);
  expect(slideMoved(live(1), live(2))).toBe(true);
  expect(slideMoved(null, live(null))).toBe(false);
});

it('keeps one backdrop only for matching slide wipes and dissolves', () => {
  const screen = themeScreens[0];
  if (screen === undefined) throw new Error('Missing screen');
  const theme = themeOutput();
  const before = {...live(1), themeOutput: theme};
  const next = {...live(2), themeOutput: theme};
  const context = {...audience, screen};
  expect(slideChangeOf(before, next, context)).toMatchObject({
    route: 'contents',
  });
  expect(slideChangeOf(before, next, {...context, presenter: true})).toEqual({
    kind: 'change',
    effect: WIPE,
  });
  expect(
    slideChangeOf(before, next, {
      ...context,
      presenter: true,
      playingVideo: true,
    }),
  ).toMatchObject({route: 'contents'});
  const slide = next.layers.slide;
  if (slide === null) throw new Error('Missing slide');
  const withEffect = (
    kind: 'push' | 'dissolve' | 'fadeThrough',
  ): LiveState => ({
    ...next,
    layers: {...next.layers, slide: {...slide, transition: {kind, sec: 2}}},
  });
  expect(slideChangeOf(before, withEffect('dissolve'), context)).toMatchObject({
    route: 'contents',
  });
  expect(slideChangeOf(before, withEffect('push'), context)).toEqual({
    kind: 'change',
    effect: {kind: 'push', sec: 2},
  });
  const different = {
    ...next,
    themeOutput: themeOutput(undefined, {
      background: {kind: 'color', color: '#123456'},
    }),
  };
  expect(slideChangeOf(before, different, context)).toEqual({
    kind: 'change',
    effect: WIPE,
  });
  const fade = withEffect('fadeThrough');
  for (const presenter of [false, true]) {
    const output = {...context, presenter};
    expect(slideChangeOf(before, fade, output)).toMatchObject({
      route: 'contents',
    });
    expect(
      slideChangeOf(
        before,
        {...fade, themeOutput: different.themeOutput},
        output,
      ),
    ).toEqual({
      kind: 'change',
      effect: {kind: 'fadeThrough', sec: 2},
    });
  }
  const layout = theme.theme.screens.audience;
  if (layout.mode !== 'own') throw new Error('Missing layout');
  const resized = {
    ...layout,
    elements: layout.elements.map(element =>
      element.kind === 'background'
        ? {...element, frame: {...element.frame, w: 100}}
        : element,
    ),
  };
  const changed = {
    ...next,
    themeOutput: {
      ...theme,
      theme: {
        ...theme.theme,
        screens: {...theme.theme.screens, audience: resized},
      },
    },
  };
  expect(slideChangeOf(before, changed, context)).toEqual({
    kind: 'change',
    effect: WIPE,
  });
});
