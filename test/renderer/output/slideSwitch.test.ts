import {afterEach, beforeEach, expect, it, vi, type MockInstance} from 'vitest';
import {OUTPUT_REVEAL_DEADLINE_MS} from '@core/output/revealDeadline';
import type {SlideTransition} from '@core/schema/slides/slideTransition';
import {CUT, SlideSwitch} from '@renderer/output/slideSwitch';
import {OutputRenderer} from '@renderer/rendering/outputRenderer';
import {startTransitionLog} from '@renderer/output/transitionLog';
import {themeOutput, themeScreens} from '@fixtures/core/themeOutput';
import {emptyLayers} from '@core/schema/live/live';
import {MAIN_SCREEN} from '@fixtures/core/screenIds';
import type {RendererLogEntry} from '@core/schema/app/ipcPayloads';

const DISSOLVE: SlideTransition = {kind: 'dissolve', sec: 1};
const cancels: Array<() => void> = [];
let finish: Array<() => void> = [];

// NOTE(0913vision): jsdom has no animations.
Object.defineProperty(HTMLElement.prototype, 'animate', {
  configurable: true,
  value: () => {
    const cancel = vi.fn();
    cancels.push(cancel);
    return {
      cancel,
      finished: new Promise<void>(resolve => finish.push(resolve)),
    };
  },
});

beforeEach(() => {
  vi.useFakeTimers();
  cancels.length = 0;
  finish = [];
});
afterEach(() => vi.useRealTimers());

function setup(present?: (effect: SlideTransition) => void) {
  const parent = document.createElement('div');
  const pages: Array<{
    readonly renderer: OutputRenderer;
    readonly surface: HTMLElement;
    readonly freeze: MockInstance;
    readonly dispose: MockInstance;
  }> = [];
  const onLate = vi.fn();
  const onError = vi.fn();
  const write = vi.fn<(entry: RendererLogEntry) => void>();
  const slides = new SlideSwitch({
    create: () => {
      const renderer = new OutputRenderer(parent, {
        mediaUrl: String,
        onError: vi.fn(),
      });
      pages.push({
        renderer,
        surface: renderer.transitionSurface(),
        freeze: vi.spyOn(renderer, 'freeze'),
        dispose: vi.spyOn(renderer, 'dispose'),
      });
      return renderer;
    },
    present,
    transitionStarted: effect => startTransitionLog(write, MAIN_SCREEN, effect),
    onLate,
    onError,
  });
  const change = (
    effect: SlideTransition,
    complete = true,
  ): {ready: boolean} => {
    const state = {ready: complete};
    slides.change(effect, {draw: () => undefined, complete: () => state.ready});
    return state;
  };
  return {slides, pages, change, onLate, onError, write};
}

it('logs exactly one pair for each animation that starts, including an interrupted one', async () => {
  const {slides, change, write} = setup();
  change(DISSOLVE, false);
  expect(write).not.toHaveBeenCalled();
  change(CUT);
  expect(write).not.toHaveBeenCalled();
  change(DISSOLVE);
  expect(write).toHaveBeenCalledExactlyOnceWith({
    level: 'info',
    message: 'output window transition',
    transition: {
      screen: MAIN_SCREEN,
      type: 'transitioning',
      kind: 'dissolve',
      set: 1000,
    },
  });
  slides.end();
  finish.forEach(done => done());
  await vi.advanceTimersByTimeAsync(0);
  expect(write).toHaveBeenCalledTimes(2);
  expect(write.mock.lastCall?.[0]).toMatchObject({
    level: 'info',
    message: 'output window transition',
    transition: {
      screen: MAIN_SCREEN,
      type: 'transitioned',
      kind: 'dissolve',
      set: 1000,
    },
  });
  const end = write.mock.lastCall?.[0]?.transition;
  expect(end?.type === 'transitioned' && end.taken).toBeGreaterThanOrEqual(0);
  slides.dispose();
  expect(write).toHaveBeenCalledTimes(2);
});

it.each(['settle', 'interrupt'])('ends a timed page fade on %s', async end => {
  const present = vi.fn();
  const {slides, pages, change} = setup(present);
  const effect = {kind: 'fadeThrough', sec: 2} as const;
  change(effect);
  expect(present).toHaveBeenLastCalledWith(effect, true);
  expect(slides.changing).toBe(true);
  if (end === 'interrupt') slides.end();
  finish.forEach(done => done());
  await vi.advanceTimersByTimeAsync(0);
  expect(slides.changing).toBe(false);
  expect(pages[0]?.dispose).toHaveBeenCalledOnce();
  expect(slides.renderer()).toBe(pages[1]?.renderer);
  expect(pages[1]?.surface.style.zIndex).toBe('');
  expect(pages[1]?.surface.style.visibility).toBe('');
  expect(pages[1]?.surface.style.opacity).toBe('');
  slides.dispose();
});

it('shows the next slide with its transition over the one that shows', async () => {
  const {slides, pages, change} = setup();
  slides.renderer();
  change(DISSOLVE);
  const [old, next] = pages;
  expect(old?.freeze).toHaveBeenCalledOnce();
  expect(next?.surface.style.visibility).toBe('');
  expect(next?.surface.style.zIndex).toBe('1');
  expect(slides.changing).toBe(true);
  expect(old?.dispose).not.toHaveBeenCalled();
  finish.forEach(done => done());
  await vi.advanceTimersByTimeAsync(0);
  expect(slides.changing).toBe(false);
  expect(old?.dispose).toHaveBeenCalledOnce();
  expect(slides.renderer()).toBe(next?.renderer);
  expect(next?.surface.style.zIndex).toBe('');
});

it('keeps the next slide out of sight until it is drawn completely', async () => {
  const {slides, pages, change} = setup();
  slides.renderer();
  const state = change(DISSOLVE, false);
  await vi.advanceTimersByTimeAsync(40);
  expect(pages[1]?.surface.style.visibility).toBe('hidden');
  state.ready = true;
  await vi.advanceTimersByTimeAsync(40);
  expect(pages[1]?.surface.style.visibility).toBe('');
});

it('shows a slide that does not get ready after its deadline, and says so', async () => {
  const {slides, pages, change, onLate} = setup();
  slides.renderer();
  change(DISSOLVE, false);
  await vi.advanceTimersByTimeAsync(OUTPUT_REVEAL_DEADLINE_MS + 20);
  expect(onLate).toHaveBeenCalledWith(pages[1]?.renderer);
  expect(pages[1]?.surface.style.visibility).toBe('');
});

it('ends a running transition when the next slide comes', () => {
  const {slides, pages, change} = setup();
  slides.renderer();
  change(DISSOLVE);
  change(DISSOLVE);
  expect(cancels[0]).toHaveBeenCalledOnce();
  expect(pages[0]?.dispose).toHaveBeenCalledOnce();
  expect(pages[1]?.freeze).toHaveBeenCalledOnce();
  expect(pages[1]?.dispose).not.toHaveBeenCalled();
  expect(slides.renderer()).toBe(pages[2]?.renderer);
});

it('keeps the picture on screen when a slide was never shown', () => {
  const {slides, pages, change} = setup();
  slides.renderer();
  change(DISSOLVE, false);
  change(DISSOLVE);
  expect(pages[1]?.dispose).toHaveBeenCalledOnce();
  expect(pages[0]?.dispose).not.toHaveBeenCalled();
  expect(slides.changing).toBe(true);
});

it('shows the slide whole when its transition is ended', () => {
  const {slides, pages, change} = setup();
  slides.renderer();
  change(DISSOLVE);
  slides.end();
  expect(cancels[0]).toHaveBeenCalledOnce();
  expect(slides.changing).toBe(false);
  expect(slides.renderer()).toBe(pages[1]?.renderer);
  expect(pages[1]?.surface.style.visibility).toBe('');
});

it('leaves the transition to the presenter when there is one', () => {
  const present = vi.fn<(effect: SlideTransition) => void>();
  const {slides, pages, change, write} = setup(present);
  slides.renderer();
  change(DISSOLVE);
  expect(present.mock.calls.map(([effect]) => effect)).toEqual([CUT, DISSOLVE]);
  expect(cancels).toEqual([]);
  expect(pages[0]?.dispose).toHaveBeenCalledOnce();
  expect(slides.changing).toBe(false);
  expect(write).not.toHaveBeenCalled();
});

it('runs the animation even if reporting its start fails', () => {
  const {slides, change, write} = setup();
  using error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  write.mockImplementationOnce(() => {
    throw new Error('log unavailable');
  });
  change(DISSOLVE);
  expect(error).toHaveBeenCalledOnce();
  expect(slides.changing).toBe(true);
  slides.end();
  expect(slides.changing).toBe(false);
  expect(write).toHaveBeenCalledTimes(2);
});

it('shows the slide when its transition fails', () => {
  const present = vi.fn((effect: SlideTransition) => {
    if (effect !== CUT) throw new Error('no presenter');
  });
  const {slides, pages, change, onError} = setup(present);
  slides.renderer();
  change(DISSOLVE);
  expect(onError).toHaveBeenCalledOnce();
  expect(pages[1]?.surface.style.visibility).toBe('');
  expect(slides.changing).toBe(false);
});

it('frees both slides', () => {
  const {slides, pages, change} = setup();
  slides.renderer();
  change(DISSOLVE);
  slides.dispose();
  for (const page of pages) expect(page.dispose).toHaveBeenCalledOnce();
});

it('keeps the same backdrop through a timed page change, interruption and clear', () => {
  const present = vi.fn();
  const {slides, pages} = setup(present);
  const first = slides.renderer().transitionSurface();
  const backdrop = first.querySelector('[data-theme-backdrop]');
  expect(backdrop).not.toBeNull();
  const change = (ready: boolean) =>
    slides.change(DISSOLVE, {
      route: 'contents',
      draw: () => undefined,
      complete: () => ready,
    });
  change(false);
  expect(first.contains(backdrop)).toBe(true);
  change(true);
  expect(pages[1]?.dispose).toHaveBeenCalledOnce();
  expect(present).toHaveBeenLastCalledWith(DISSOLVE, true);
  expect(slides.changing).toBe(true);
  change(true);
  slides.end();
  expect(slides.renderer().transitionSurface().contains(backdrop)).toBe(true);
  expect(slides.changing).toBe(false);
  expect(present).toHaveBeenLastCalledWith(CUT);
  slides.dispose();
});

it('never pauses, replaces or reloads the playing background during a shared wipe', async () => {
  using play = vi
    .spyOn(HTMLMediaElement.prototype, 'play')
    .mockResolvedValue(undefined);
  using pause = vi
    .spyOn(HTMLMediaElement.prototype, 'pause')
    .mockReturnValue(undefined);
  using load = vi
    .spyOn(HTMLMediaElement.prototype, 'load')
    .mockReturnValue(undefined);
  const {slides} = setup();
  const screen = themeScreens[0];
  if (screen === undefined) throw new Error('Missing screen');
  const draw = () =>
    slides
      .renderer()
      .render(
        {...emptyLayers(), media: {mediaId: 'video', loop: true, startedAt: 1}},
        {screen, theme: themeOutput()},
      );
  draw();
  const video = slides
    .renderer()
    .transitionSurface()
    .querySelector('video[src]');
  expect(video).not.toBeNull();
  pause.mockClear();
  load.mockClear();
  slides.change(
    {kind: 'wipe', sec: 2},
    {route: 'contents', draw, complete: () => true},
  );
  expect(
    slides.renderer().transitionSurface().querySelector('video[src]'),
  ).toBe(video);
  finish.forEach(done => done());
  await vi.advanceTimersByTimeAsync(0);
  expect(slides.changing).toBe(false);
  expect(
    slides.renderer().transitionSurface().querySelector('video[src]'),
  ).toBe(video);
  expect(play).toHaveBeenCalledOnce();
  expect(pause).not.toHaveBeenCalled();
  expect(load).not.toHaveBeenCalled();
  slides.dispose();
});
