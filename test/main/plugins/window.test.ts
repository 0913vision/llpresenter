import type {BrowserWindowConstructorOptions} from 'electron';
import {beforeEach, expect, it, vi} from 'vitest';
import type {PluginWindowPlacement} from '@core/schema/app/appConfig';
import {createPluginWindow} from '@main/plugins/window';
import type {WindowMode} from '@main/base/renderers/windowMode';
import {recordingLogger} from '@fixtures/main/displays/testing';

const {NativeWindow, left, primary} = await vi.hoisted(async () => {
  const {EventEmitter} = await import('node:events');
  const left = {x: -1280, y: 0, width: 1280, height: 800};
  const primary = {x: 0, y: 0, width: 1920, height: 1040};

  class NativeWindow extends EventEmitter {
    static instances: NativeWindow[] = [];
    readonly webContents = new EventEmitter();
    readonly removeMenu = vi.fn();
    readonly isVisible = vi.fn(() => false);
    readonly focus = vi.fn();
    readonly show = vi.fn();
    readonly isMinimized = vi.fn(() => false);
    readonly restore = vi.fn();
    readonly isDestroyed = vi.fn(() => false);
    readonly getBounds = vi.fn(() => ({
      x: 100,
      y: 60,
      width: 1200,
      height: 800,
    }));
    readonly getNormalBounds = this.getBounds;
    readonly destroy = vi.fn(() => {
      this.isDestroyed.mockReturnValue(true);
      this.emit('closed');
    });

    constructor(readonly options: BrowserWindowConstructorOptions = {}) {
      super();
      NativeWindow.instances.push(this);
    }
  }
  return {NativeWindow, left, primary};
});

vi.mock('electron', () => ({
  BrowserWindow: NativeWindow,
  screen: {
    getAllDisplays: () => [{bounds: left}, {bounds: primary}],
    getDisplayMatching: ({x}: {readonly x: number}) => ({
      workArea: x < 0 ? left : primary,
    }),
  },
}));

vi.mock('@main/base/renderers/page', () => ({
  blockNavigation: vi.fn(),
  startLoading: vi.fn(async () => undefined),
}));

beforeEach(() => {
  NativeWindow.instances.length = 0;
});

function setup(mode: WindowMode, saved?: PluginWindowPlacement) {
  const remember = vi.fn();
  const window = createPluginWindow(
    {x: 100, y: 60, width: 1200, height: 800},
    {
      id: 'clock',
      name: 'Clock',
      ui: {page: 'index.html', width: 480, height: 309},
    },
    {mode, log: recordingLogger(), saved: () => saved, remember},
  );
  const native = NativeWindow.instances[0];
  if (!native) throw new Error('Missing plugin window');
  return {native, remember, window};
}

const placement = {
  id: 'clock',
  x: -600,
  y: 90,
  width: 500,
  height: 360,
  maximized: false,
};

it('restores a reachable placement and remembers normal bounds on move and resize', () => {
  const {native, remember} = setup('normal', placement);
  expect(native.options).toMatchObject({
    x: -600,
    y: 90,
    width: 500,
    height: 360,
  });
  const bounds = {x: 100, y: 100, width: 320, height: 280};
  native.getNormalBounds.mockReturnValue(bounds);
  native.emit('moved');
  native.emit('resized');
  expect(remember.mock.calls).toEqual([
    [{...bounds, id: 'clock', maximized: false}],
    [{...bounds, id: 'clock', maximized: false}],
  ]);
});

it('places an unreachable window beside the control window at its saved size', () => {
  const {native} = setup('normal', {...placement, x: -5100});
  expect(native.options).toMatchObject({
    x: 1300,
    y: 60,
    width: 500,
    height: 360,
  });
});

it('starts with room for the header and never reveals an offscreen window', () => {
  const {native, window} = setup('offscreen');
  expect(native.options).toMatchObject({
    x: 1300,
    y: 60,
    width: 480,
    height: 343,
    frame: false,
    show: false,
    skipTaskbar: true,
    webPreferences: {offscreen: {useSharedTexture: true}},
  });
  native.emit('ready-to-show');
  native.isMinimized.mockReturnValue(true);
  window.focus();
  expect(native.show).not.toHaveBeenCalled();
  expect(native.restore).not.toHaveBeenCalled();
  expect(native.focus).not.toHaveBeenCalled();
});

it('reveals the painted window, restores it on focus and saves it on close', () => {
  const {native, remember, window} = setup('normal');
  window.focus();
  expect(native.show).not.toHaveBeenCalled();
  native.emit('ready-to-show');
  expect(native.show).toHaveBeenCalledOnce();
  native.isVisible.mockReturnValue(true);
  native.isMinimized.mockReturnValue(true);
  window.focus();
  expect(native.restore).toHaveBeenCalledOnce();
  expect(native.focus).toHaveBeenCalledOnce();
  window.close();
  expect(remember).toHaveBeenCalledOnce();
  expect(native.destroy).toHaveBeenCalledOnce();
});

it('closes on plain Escape and ignores modified Escape', () => {
  const {native} = setup('normal');
  const event = {preventDefault: vi.fn()};
  const escape = {type: 'keyDown', key: 'Escape'};
  native.webContents.emit('before-input-event', event, {
    ...escape,
    shift: true,
  });
  expect(native.destroy).not.toHaveBeenCalled();
  native.webContents.emit('before-input-event', event, escape);
  expect(event.preventDefault).toHaveBeenCalledOnce();
  expect(native.destroy).toHaveBeenCalledOnce();
});
