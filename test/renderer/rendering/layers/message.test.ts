import {expect, it, vi} from 'vitest';
import {type TextStyle} from '@core/overlays/textStyle';
import {emptyLayers, type LiveLayers} from '@core/schema/live/live';
import {DEFAULT_MESSAGE_STYLE} from '@core/schema/tools/messages';
import {MESSAGE_BAND} from '@core/screens/messageStyle';
import {classes} from '@renderer/rendering/classes';
import {messageLayer} from '@renderer/rendering/layers/message';
import type {RenderFrame, RenderLayerOptions} from '@renderer/rendering/layer';
import {THEME_MAIN, THEME_STAGE} from '@fixtures/core/themeOutput';

const LAYERS: LiveLayers = {
  ...emptyLayers(),
  message: {messageId: 'invented', text: 'Welcome'},
};

const OPTIONS: RenderLayerOptions = {
  mediaUrl: mediaId => `https://media.test/${mediaId}.mp4`,
  onError: vi.fn(),
};

function setUp() {
  const parent = document.createElement('div');
  const layer = messageLayer.create(parent, OPTIONS);
  const block = () =>
    parent.querySelector<HTMLElement>(
      '[data-overlay-text]:not([hidden]) > div',
    );
  const band = () =>
    parent.querySelector<HTMLElement>(`.${classes.band}.${classes.shown}`);
  return {layer, block, band};
}

it('draws a message in the built-in 기본 band, not in the lyric style', () => {
  const {layer, block, band} = setUp();
  layer.render(LAYERS, {
    messageStyle: DEFAULT_MESSAGE_STYLE,
    messageBand: MESSAGE_BAND,
  });
  expect(band()?.textContent).toBe('Welcome');
  expect(band()?.style.fontWeight).toBe('600');
  expect(band()?.style.fontSize).toBe('54px');
  expect(band()?.style.padding).toBe('17.28px 76.8px');
  expect(band()?.style.color).toBe('rgb(255, 255, 255)');
  expect(band()?.style.backgroundColor).toContain('72%');
  expect(
    band()
      ?.querySelector<HTMLElement>(`.${classes.bandText}`)
      ?.style.getPropertyValue('-webkit-line-clamp'),
  ).toBe('2');
  expect(block()).toBeNull();
});

it('draws the band opaque when the frame says the screen background is chroma', () => {
  const {layer, band} = setUp();
  layer.render(LAYERS, {
    messageStyle: DEFAULT_MESSAGE_STYLE,
    messageBand: {
      ...MESSAGE_BAND,
      background: {color: '#000000', opacity: 100},
    },
  });
  expect(band()?.style.backgroundColor).toContain('100%');
  layer.render(LAYERS, {
    messageStyle: DEFAULT_MESSAGE_STYLE,
    messageBand: MESSAGE_BAND,
  });
  expect(band()?.style.backgroundColor).toContain('72%');
});

it('draws a message in the band when there is no frame or no chosen style', () => {
  const {layer, band, block} = setUp();
  layer.render(LAYERS);
  expect(band()?.textContent).toBe('Welcome');
  expect(block()).toBeNull();
});

it('suppresses both the default band and saved style on a stage screen', () => {
  const {layer, block, band} = setUp();
  layer.render(LAYERS);
  expect(band()?.textContent).toBe('Welcome');
  const screen = {id: THEME_STAGE, kind: 'stage'} as const;
  layer.render(LAYERS, {screen});
  expect(band()).toBeNull();
  layer.render(LAYERS, {screen, messageStyle: DEFAULT_MESSAGE_STYLE});
  expect(block()).toBeNull();
});

it.each([
  [1920, 1080, {normal: 54, large: 120}],
  [1280, 720, {normal: 36, large: 80}],
])(
  'resizes a visible band at %i × %i without replacing its text',
  (width, height, {normal, large}) => {
    const {layer, band} = setUp();
    const screen = {id: THEME_MAIN, kind: 'audience' as const};
    layer.rescale?.(Math.min(width / 1920, height / 1080));
    layer.render(LAYERS, {screen});
    const shown = band();
    const text = shown?.firstChild;
    expect(shown?.style.fontSize).toBe(`${normal}px`);
    layer.render(LAYERS, {screen: {...screen, messageSize: 120}});
    expect(band()?.firstChild).toBe(text);
    expect(shown?.style.fontSize).toBe(`${large}px`);
    expect(parseFloat(shown?.style.paddingTop ?? '')).toBeCloseTo(large * 0.32);
    expect(parseFloat(shown?.style.paddingLeft ?? '')).toBeCloseTo(
      (large * 76.8) / 54,
    );
    layer.render(LAYERS, {screen});
    expect(shown?.style.fontSize).toBe(`${normal}px`);
  },
);

it('overrides the size of a saved style on one screen', () => {
  const {layer, block} = setUp();
  const messageStyle = {...DEFAULT_MESSAGE_STYLE, size: 80};
  layer.render(LAYERS, {
    messageStyle,
    screen: {id: THEME_MAIN, kind: 'broadcast', messageSize: 120},
  });
  expect(block()?.style.fontSize).toBe('120px');
  expect(messageStyle.size).toBe(80);
});

it('scales the band with the screen and hides it when the message ends', () => {
  const {layer, band} = setUp();
  layer.render(LAYERS);
  layer.rescale?.(0.5);
  expect(band()?.style.fontSize).toBe('27px');
  expect(band()?.style.padding).toBe('8.64px 38.4px');
  layer.render(emptyLayers());
  expect(band()).toBeNull();
});

it('redraws a showing message when its screen picks another style', () => {
  const {layer, block, band} = setUp();
  const frame = (messageStyle: TextStyle): RenderFrame => ({
    messageStyle,
  });
  layer.render(LAYERS, frame(DEFAULT_MESSAGE_STYLE));
  expect(band()).toBeNull();
  expect(block()?.style.color).toBe('rgb(255, 255, 255)');

  layer.render(LAYERS, frame({...DEFAULT_MESSAGE_STYLE, color: '#00FF00'}));

  expect(block()?.textContent).toBe('Welcome');
  expect(block()?.style.color).toBe('rgb(0, 255, 0)');
  expect(band()).toBeNull();
});
