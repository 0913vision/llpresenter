import {BrowserWindow} from 'electron';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {
  applyScreensBounds,
  rememberScreensWindow,
  screensBounds,
} from '@main/windows/screens';
import type {AppConfig} from '@core/schema/app/appConfig';

const mocks = vi.hoisted(() => ({
  primary: {x: 0, y: 0, width: 3440, height: 1440},
  area: {x: 0, y: 0, width: 1920, height: 1080},
}));
vi.mock('electron', () => ({
  screen: {
    getPrimaryDisplay: () => ({workArea: mocks.primary}),
    getDisplayMatching: ({x}: {x: number}) => ({
      workArea: x >= mocks.primary.width ? mocks.area : mocks.primary,
    }),
  },
  BrowserWindow: class {
    readonly getBounds = vi.fn(() => ({...mocks.area}));
    readonly isDestroyed = vi.fn(() => false);
    readonly isMaximized = vi.fn(() => false);
    readonly getNormalBounds = vi.fn(() => ({
      x: 100,
      y: 80,
      width: 1400,
      height: 800,
    }));
    readonly setBounds = vi.fn();
    readonly setMinimumSize = vi.fn();
    readonly setResizable = vi.fn();
    readonly setMaximizable = vi.fn();
    readonly maximize = vi.fn();
    readonly unmaximize = vi.fn();
  },
}));

beforeEach(() =>
  Object.assign(mocks.area, {x: 3440, y: 222, width: 1920, height: 1080}),
);

function config(screensWindow?: AppConfig['screensWindow']) {
  return {screensWindow, setScreensWindow: vi.fn()};
}

describe('screen editor placement in the shared window', () => {
  it('centers the first editor on the control window’s second display', () => {
    expect(screensBounds(config(), new BrowserWindow())).toEqual({
      x: 3600,
      y: 312,
      width: 1600,
      height: 900,
      minWidth: 1280,
      minHeight: 720,
    });
  });

  it('clamps minimums to a small work area', () => {
    Object.assign(mocks.area, {width: 1000, height: 600});
    expect(screensBounds(config(), new BrowserWindow())).toEqual({
      x: 3440,
      y: 222,
      width: 1000,
      height: 600,
      minWidth: 1000,
      minHeight: 600,
    });
  });

  it('restores saved placement on the primary display even with control elsewhere', () => {
    const saved = {x: 100, y: 80, width: 1400, height: 800, maximized: false};
    expect(screensBounds(config(saved), new BrowserWindow())).toMatchObject({
      x: 100,
      y: 80,
      width: 1400,
      height: 800,
    });
  });

  it('clamps saved placement within the matching monitor', () => {
    expect(
      screensBounds(
        config({x: 9999, y: -500, width: 1400, height: 800, maximized: false}),
        new BrowserWindow(),
      ),
    ).toMatchObject({x: 3960, y: 222, width: 1400, height: 800});
  });

  it('restores resizability and maximization after preferences', () => {
    const win = new BrowserWindow();
    applyScreensBounds(
      {win, control: new BrowserWindow()},
      config({x: 100, y: 80, width: 1400, height: 800, maximized: true}),
      'normal',
    );
    expect(win.setResizable).toHaveBeenCalledWith(true);
    expect(win.setMinimumSize).toHaveBeenCalledWith(1280, 720);
    expect(win.setBounds).toHaveBeenCalledWith({
      x: 100,
      y: 80,
      width: 1400,
      height: 800,
    });
    expect(win.maximize).toHaveBeenCalledOnce();
  });

  it('saves normal bounds plus maximization and leaves offscreen runs untouched', () => {
    const win = new BrowserWindow();
    const placement = config();
    rememberScreensWindow(win, placement, 'normal');
    expect(placement.setScreensWindow).toHaveBeenCalledWith({
      x: 100,
      y: 80,
      width: 1400,
      height: 800,
      maximized: false,
    });
    placement.setScreensWindow.mockClear();
    rememberScreensWindow(win, placement, 'offscreen');
    applyScreensBounds(
      {win, control: new BrowserWindow()},
      config({x: 100, y: 80, width: 1400, height: 800, maximized: true}),
      'offscreen',
    );
    expect(placement.setScreensWindow).not.toHaveBeenCalled();
    expect(win.maximize).not.toHaveBeenCalled();
  });
});
