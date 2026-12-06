import {expect, it, onTestFinished, vi} from 'vitest';
import {emptyLayers} from '@core/schema/live/live';
import type {LiveItem} from '@core/schema/live/liveTheme';
import {shownText} from '@fixtures/core/liveSlide';
import {themeOutput, themeScreens} from '@fixtures/core/themeOutput';
import {classes} from '@renderer/rendering/classes';
import type {RenderFrame} from '@renderer/rendering/layer';
import {OutputRenderer} from '@renderer/rendering/outputRenderer';

const item: LiveItem = {id: 'item', kind: 'song', source: 'service'};
const empty = emptyLayers();
const slide = {...shownText('First line'), itemId: item.id, position: 0};

it.each(themeScreens)(
  'restores the retained background with the lyrics on $kind',
  async screen => {
    vi.spyOn(HTMLMediaElement.prototype, 'play')
      .mockResolvedValue(undefined)
      .mockRejectedValueOnce(
        new DOMException('Image source', 'NotSupportedError'),
      );
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockReturnValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockReturnValue(undefined);
    const parent = document.createElement('div');
    document.body.append(parent);
    const onError = vi.fn();
    const output = new OutputRenderer(parent, {
      mediaUrl: id => `https://media.test/${id}`,
      onError,
      transparent: screen.kind === 'broadcast',
    });
    onTestFinished(() => {
      output.dispose();
      parent.remove();
    });
    const outputTheme = themeOutput();
    const theme = outputTheme.theme;
    const frame = {
      screen,
      item,
      theme: {
        ...outputTheme,
        theme: {
          ...theme,
          screens: {...theme.screens, [screen.kind]: theme.screens.audience},
        },
      },
    };
    const media = {mediaId: 'background', loop: true, startedAt: 1};
    const live = {...empty, slide, media};
    output.render(live, frame);
    await Promise.resolve();
    const image = parent.querySelector<HTMLImageElement>('img[src]');
    if (image === null) throw new Error('Missing background image');
    image.decode = vi.fn().mockResolvedValue(undefined);
    image.dispatchEvent(new Event('load'));
    await Promise.resolve();
    expect(image.classList.contains(classes.shown)).toBe(true);

    output.render(empty, {...frame, item: {...item, contentCleared: true}});
    expect(image.closest('[hidden]')).not.toBeNull();
    expect(image.getAttribute('src')).toBe('https://media.test/background');

    output.render(live, frame);
    expect(image.closest('[hidden]')).toBeNull();
    expect(image.classList.contains(classes.shown)).toBe(true);
    const lyrics = parent.querySelector('[data-kind="text"]');
    expect(lyrics?.closest('[hidden]')).toBeNull();
    expect(lyrics?.textContent).toBe('First line');
    expect(image.decode).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();

    output.render(empty, {...frame, item: {...item, contentCleared: true}});
    output.render({...live, media: {...media, mediaId: 'replacement'}}, frame);
    expect(image.hasAttribute('src')).toBe(false);
  },
);

it('still fades the cleared lyrics before hiding the theme', () => {
  const screen = themeScreens.find(value => value.kind === 'audience');
  if (screen === undefined) throw new Error('Missing audience screen');
  const parent = document.createElement('div');
  const output = new OutputRenderer(parent, {
    mediaUrl: id => id,
    onError: vi.fn(),
  });
  onTestFinished(() => output.dispose());
  let now = 1;
  const frame: RenderFrame = {
    theme: themeOutput(),
    screen,
    item,
    timers: {list: [], runs: undefined, now: () => ({timer: now, wall: now})},
  };
  output.render({...empty, slide}, frame);
  const cleared: RenderFrame = {
    ...frame,
    item: {...item, contentCleared: true},
    clearEffects: [
      {target: {kind: 'layer', layer: 'slide'}, since: 1, durationMs: 100},
    ],
  };
  now = 51;
  output.render(empty, cleared);
  const lyrics = parent.querySelector<HTMLElement>('[data-kind="text"]');
  expect(lyrics?.style.opacity).toBe('0.5');
  expect(lyrics?.textContent).toBe('First line');
  now = 101;
  output.render(empty, cleared);
  expect(lyrics?.closest('[hidden]')).not.toBeNull();
});
