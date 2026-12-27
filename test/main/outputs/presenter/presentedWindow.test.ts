import type {EventEmitter} from 'node:events';
import {emptyLiveState} from '@core/schema/live/live';
import {afterEach, describe, expect, it, vi, type Mock} from 'vitest';
import type {OutputWindowHandle} from '@main/outputs/outputWindow';
import type {OutputScreen} from '@main/outputs/screens';

type PageContents = EventEmitter & {
  readonly setFrameRate: Mock;
  readonly stopPainting: Mock;
  readonly startPainting: Mock;
  readonly reload: Mock;
  readonly forcefullyCrashRenderer: Mock;
  readonly executeJavaScript: Mock;
};

interface PageRecord {
  readonly options: Record<string, unknown>;
  readonly contents: PageContents;
  readonly setSize: Mock;
  readonly setContentSize: Mock;
  destroyed: boolean;
}

interface ChildRecord {
  readonly emitter: EventEmitter;
  readonly posted: Array<Record<string, unknown>>;
  killed: boolean;
}

const mocks = vi.hoisted(() => {
  const windows: PageRecord[] = [];
  const children: ChildRecord[] = [];
  const display = {id: 1, displayFrequency: 60, scaleFactor: 1};
  return {windows, children, display, load: vi.fn(async () => undefined)};
});

vi.mock('electron', async () => {
  const {EventEmitter: Emitter} = await import('node:events');
  class MockBrowserWindow extends Emitter {
    readonly webContents: PageContents;
    private destroyedFlag = false;
    private size = {width: 0, height: 0};
    constructor(options: Record<string, unknown>) {
      super();
      const contents = Object.assign(new Emitter(), {
        setFrameRate: vi.fn(),
        stopPainting: vi.fn(),
        startPainting: vi.fn(),
        reload: vi.fn(),
        forcefullyCrashRenderer: vi.fn(),
        executeJavaScript: vi.fn().mockResolvedValue(0),
      });
      this.webContents = contents;
      const record = {
        options,
        contents,
        setSize: this.setSize,
        setContentSize: this.setContentSize,
        destroyed: false,
      };
      mocks.windows.push(record);
      this.on('destroy-record', () => {
        record.destroyed = true;
      });
    }
    readonly setSize = vi.fn((width: number, height: number) => {
      this.size = {width, height};
    });
    readonly setContentSize = vi.fn((width: number, height: number) => {
      this.size = {width, height};
    });
    getSize(): number[] {
      return [this.size.width, this.size.height];
    }
    getContentBounds() {
      return {x: 0, y: 0, ...this.size};
    }
    setTitle(): void {}
    isDestroyed(): boolean {
      return this.destroyedFlag;
    }
    destroy(): void {
      this.destroyedFlag = true;
      this.emit('destroy-record');
    }
  }
  return {
    BrowserWindow: MockBrowserWindow,
    screen: {
      getDisplayMatching: () => mocks.display,
      dipToScreenRect: (
        _window: unknown,
        rect: {x: number; y: number; width: number; height: number},
      ) => ({
        ...rect,
        width: Math.round(rect.width * mocks.display.scaleFactor),
        height: Math.round(rect.height * mocks.display.scaleFactor),
      }),
    },
    utilityProcess: {
      fork: () => {
        const emitter = new Emitter();
        const posted: Array<Record<string, unknown>> = [];
        const child: ChildRecord = {emitter, posted, killed: false};
        mocks.children.push(child);
        return Object.assign(emitter, {
          postMessage: (message: Record<string, unknown>) => {
            child.posted.push(message);
          },
          kill: () => {
            child.killed = true;
          },
        });
      },
    },
  };
});
vi.mock('@main/base/renderers/page', () => ({
  blockNavigation: () => undefined,
  startLoading: mocks.load,
}));
vi.mock('@main/outputs/window/electronWindow', () => ({
  OUTPUT_BACKGROUND: '#000000',
}));

const {createPresentedOutputWindow} =
  await import('@main/outputs/presenter/presentedWindow');
const {presenterPageReady} =
  await import('@main/outputs/presenter/presenterPage');
const {presenterLiveChanged, presentTransition} =
  await import('@main/outputs/presenter/presenterPart');
const {PRESENTER_STALL_MS} =
  await import('@main/outputs/presenter/presenterFrames');
const {subscribeNativeMirror} =
  await import('@main/outputs/previews/nativeMirror');

const screen: OutputScreen = {
  id: 'main',
  name: '회중 화면',
  kind: 'audience',
  method: 'fullscreen',
  display: null,
  onDisconnect: 'window',
};
const monitor = {x: 1920, y: 0, width: 1920, height: 1080};

function fallbackWindow(): OutputWindowHandle & {
  calls: string[];
} {
  const calls: string[] = [];
  const record = (name: string) => (): void => {
    calls.push(name);
  };
  return {
    calls,
    configure: record('configure'),
    prepare: record('prepare'),
    requestFrame: record('requestFrame'),
    contentSize: () => ({width: 1920, height: 1080}),
    setAlwaysOnTop: record('setAlwaysOnTop'),
    showFullScreen: record('showFullScreen'),
    showWindowed: record('showWindowed'),
    showCapture: record('showCapture'),
    prepareForMonitorRemoval: record('prepareForMonitorRemoval'),
    bringToFront: record('bringToFront'),
    bounds: () => null,
    hide: record('hide'),
    reload: async () => undefined,
    crashRenderer: record('crashRenderer'),
    ping: async () => undefined,
    destroy: record('destroy'),
  };
}

function setup(output = screen) {
  const fallbacks: Array<ReturnType<typeof fallbackWindow>> = [];
  const log = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    flush: async () => undefined,
  };
  const onRendererGone = vi.fn();
  const handle = createPresentedOutputWindow(
    output,
    {onRendererGone, onCloseRequested: vi.fn()},
    {
      log,
      window: () => {
        const made = fallbackWindow();
        fallbacks.push(made);
        return made;
      },
    },
  );
  return {handle, fallbacks, log, onRendererGone};
}

function texture(size = {width: 1920, height: 1080}) {
  const handle = Buffer.alloc(8);
  handle.writeBigUInt64LE(0x1234n);
  return {
    textureInfo: {handle: {ntHandle: handle}, visibleRect: size},
    release: vi.fn(),
  };
}

function spawned() {
  const child = mocks.children.at(-1);
  if (child === undefined) throw new Error('No presenter process');
  child.emitter.emit('spawn');
  return child;
}

function ready(child: ChildRecord): void {
  const open = child.posted.findLast(message => message['type'] === 'open');
  child.emitter.emit('message', {type: 'ready', openId: open?.['openId']});
}

function picture(child: ChildRecord): void {
  const show = child.posted.findLast(message => message['type'] === 'show');
  child.emitter.emit('message', {type: 'shown', showId: show?.['showId']});
}

afterEach(() => {
  mocks.load.mockClear();
  mocks.windows.length = 0;
  mocks.children.length = 0;
  mocks.display.scaleFactor = 1;
  mocks.display.displayFrequency = 60;
  vi.useRealTimers();
});

describe('a full screen output drawn by a presenter', () => {
  it('draws its page offscreen and opens the presenter on the monitor at its refresh', () => {
    const {handle, fallbacks} = setup();
    handle.prepare(monitor, 'fullscreen');
    expect(fallbacks).toHaveLength(0);
    const page = mocks.windows[0];
    expect(page?.options).toMatchObject({
      show: false,
      frame: false,
      thickFrame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      webPreferences: {offscreen: {useSharedTexture: true}},
    });
    expect(page?.contents.setFrameRate).toHaveBeenCalledWith(60);
    const child = spawned();
    expect(child.posted[0]).toEqual({
      type: 'open',
      openId: 1,
      bounds: monitor,
      hz: 60,
      topmost: true,
    });
    handle.destroy();
  });

  it('keeps the frame painted before the presenter is ready and releases it once copied', () => {
    const {handle} = setup();
    handle.showFullScreen(monitor, true);
    const child = spawned();
    const first = texture();
    mocks.windows[0]?.contents.emit('paint', {texture: first}, {});
    expect(child.posted.some(message => message['type'] === 'frame')).toBe(
      false,
    );
    ready(child);
    expect(child.posted.at(-1)).toEqual({
      type: 'frame',
      pid: process.pid,
      handle: '1234',
      id: 1,
      showId: 1,
    });
    expect(first.release).not.toHaveBeenCalled();
    child.emitter.emit('message', {type: 'copied', id: 2});
    expect(first.release).not.toHaveBeenCalled();
    child.emitter.emit('message', {type: 'copied', id: 1});
    expect(first.release).toHaveBeenCalledOnce();
    handle.destroy();
  });

  it('hands slide transitions of its screen to the presenter', () => {
    const {handle} = setup();
    handle.showFullScreen(monitor, true);
    const child = spawned();
    presentTransition('main', {kind: 'wipe', dir: 'right', sec: 2});
    presentTransition('main', {kind: 'push', dir: 'up', sec: 2});
    presentTransition('main', {kind: 'dissolve', sec: 2});
    presentTransition('main', {kind: 'fadeThrough', sec: 2}, true);
    presentTransition('main', {kind: 'wipe', sec: 2}, true);
    presentTransition('other', {kind: 'wipe', sec: 2});
    expect(
      child.posted.filter(message => message['type'] === 'transition'),
    ).toEqual([
      {type: 'transition', kind: 'wipe', dir: 'right', sec: 2},
      {
        type: 'transition',
        kind: 'push',
        dir: 'up',
        sec: 2,
        curve: [0.46, 0, 0.56, 1],
      },
      {type: 'transition', kind: 'dissolve', dir: 'left', sec: 2},
      {
        type: 'transition',
        kind: 'fadeThrough',
        dir: 'left',
        sec: 2,
        page: true,
      },
      {type: 'transition', kind: 'wipe', dir: 'left', sec: 2, page: true},
    ]);
    handle.destroy();
  });

  it('uses the output window for window placements', () => {
    const {handle, fallbacks} = setup();
    handle.showFullScreen(monitor, true);
    handle.showWindowed(null, false);
    expect(mocks.windows[0]?.destroyed).toBe(true);
    expect(fallbacks[0]?.calls).toContain('showWindowed');
    handle.destroy();
  });

  it('falls back to the output window in full screen when the presenter fails', () => {
    const {handle, fallbacks, log} = setup();
    handle.showFullScreen(monitor, false);
    const child = spawned();
    child.emitter.emit('message', {type: 'error', message: 'no device'});
    expect(log.warn).toHaveBeenCalled();
    expect(fallbacks[0]?.calls).toEqual([
      'configure',
      'prepare',
      'showFullScreen',
    ]);
    handle.showFullScreen(monitor, false);
    expect(mocks.children).toHaveLength(1);
    handle.destroy();
  });

  it('asks the presenter again once the output has been off after a fallback', () => {
    const {handle, fallbacks} = setup();
    handle.showFullScreen(monitor, false);
    spawned().emitter.emit('message', {type: 'error', message: 'no device'});
    expect(fallbacks[0]?.calls).toContain('showFullScreen');

    handle.hide();
    handle.showFullScreen(monitor, false);

    expect(mocks.children).toHaveLength(2);
    expect(fallbacks[0]?.calls.at(-1)).toBe('destroy');
    expect(fallbacks).toHaveLength(1);
    handle.destroy();
  });

  it('asks the presenter again when the monitor of a fallen back output went away and came back', () => {
    const {handle, fallbacks} = setup();
    handle.showFullScreen(monitor, false);
    spawned().emitter.emit('message', {type: 'error', message: 'no device'});

    handle.showWindowed({x: 480, y: 270, width: 960, height: 540}, false);
    handle.showFullScreen(monitor, false);
    expect(mocks.children).toHaveLength(2);

    spawned().emitter.emit('message', {type: 'error', message: 'no device'});
    handle.prepareForMonitorRemoval();
    handle.showFullScreen(monitor, false);
    expect(mocks.children).toHaveLength(3);
    expect(fallbacks.length).toBeGreaterThan(0);
    handle.destroy();
  });

  it('falls back to the output window when the presenter stops taking frames', () => {
    vi.useFakeTimers();
    const {handle, fallbacks, log} = setup();
    handle.showFullScreen(monitor, true);
    const child = spawned();
    ready(child);
    mocks.windows[0]?.contents.emit('paint', {texture: texture()}, {});
    child.emitter.emit('message', {type: 'copied', id: 1});
    mocks.windows[0]?.contents.emit('paint', {texture: texture()}, {});
    vi.advanceTimersByTime(PRESENTER_STALL_MS - 1);
    expect(fallbacks).toHaveLength(0);

    vi.advanceTimersByTime(1);

    expect(log.warn).toHaveBeenCalledWith(
      'output presenter unavailable; using the output window',
      {screen: 'main', reason: 'presenter stopped taking frames (3000 ms)'},
    );
    expect(fallbacks[0]?.calls).toContain('showFullScreen');
    expect(child.killed || child.posted.at(-1)?.['type'] === 'stop').toBe(true);
    handle.destroy();
  });

  it('frees a frame the presenter dropped when it opened again, and then sends the one waiting', () => {
    const {handle} = setup();
    handle.showFullScreen(monitor, true);
    const child = spawned();
    ready(child);
    const dropped = texture();
    mocks.windows[0]?.contents.emit('paint', {texture: dropped}, {});
    mocks.windows[0]?.contents.emit('paint', {texture: texture()}, {});
    const next = texture();
    mocks.windows[0]?.contents.emit('paint', {texture: next}, {});
    ready(child);
    expect(
      child.posted.filter(message => message['type'] === 'frame'),
    ).toHaveLength(2);

    child.emitter.emit('message', {type: 'copied', id: 1});

    expect(dropped.release).toHaveBeenCalledOnce();
    expect(child.posted.at(-1)).toMatchObject({type: 'frame', id: 3});
    expect(next.release).not.toHaveBeenCalled();
    handle.destroy();
  });

  it('logs a presenter window that was gone and opened again, and paints the page for it', () => {
    const {handle, log} = setup();
    handle.showFullScreen(monitor, true);
    const child = spawned();
    ready(child);
    mocks.windows[0]?.contents.emit('paint', {texture: texture()}, {});
    child.emitter.emit('message', {type: 'copied', id: 1});
    const painting = mocks.windows[0]?.contents.startPainting;
    const before = painting?.mock.calls.length ?? 0;

    child.emitter.emit('message', {type: 'reopened', openId: 1});

    expect(log.warn).toHaveBeenCalledWith(
      'output presenter window was gone; opened again',
      {screen: 'main'},
    );
    expect(painting?.mock.calls.length).toBe(before + 1);
    mocks.windows[0]?.contents.emit('paint', {texture: texture()}, {});
    expect(child.posted.at(-1)).toMatchObject({type: 'frame', id: 2});
    handle.destroy();
  });

  it('logs a window the presenter put back on its monitor', () => {
    const {handle, log} = setup();
    handle.showFullScreen(monitor, true);
    const child = spawned();
    const was = {left: 0, top: 0, right: 1920, bottom: 1080, shown: false};
    child.emitter.emit('message', {type: 'replaced', was});
    expect(log.warn).toHaveBeenCalledWith(
      'output presenter window was moved or hidden; put back',
      {screen: 'main', was},
    );
    handle.destroy();
  });
});

describe('a slide change on a shown presenter', () => {
  function showing(kind: OutputScreen['kind'] = 'audience') {
    vi.useFakeTimers();
    const output = setup({...screen, kind});
    output.handle.showFullScreen(monitor, true);
    const child = spawned();
    ready(child);
    const page = mocks.windows[0];
    page?.contents.emit('paint', {texture: texture()});
    child.emitter.emit('message', {type: 'copied', id: 1});
    picture(child);
    page?.contents.startPainting.mockClear();
    return {...output, child, page};
  }

  const live = {...emptyLiveState(), outputs: {main: true}};

  it('restarts a hung renderer after a main change without a transition signal', () => {
    const {handle, page, child, fallbacks} = showing();
    page?.contents.executeJavaScript.mockReturnValue(
      new Promise(() => undefined),
    );
    presenterLiveChanged(live, {...live, version: 1, blackScreen: true});
    vi.advanceTimersByTime(1499);
    expect(page?.contents.startPainting).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(page?.contents.startPainting).toHaveBeenCalledOnce();
    const stale = texture();
    page?.contents.emit('paint', {texture: stale});
    expect(
      child.posted.filter(message => message['type'] === 'frame'),
    ).toHaveLength(1);
    vi.advanceTimersByTime(999);
    expect(page?.contents.forcefullyCrashRenderer).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(page?.contents.forcefullyCrashRenderer).toHaveBeenCalledOnce();
    expect(stale.release).toHaveBeenCalledOnce();
    expect(mocks.windows).toHaveLength(1);
    expect(fallbacks).toHaveLength(0);
    handle.destroy();
  });

  it('keeps a still page that answers the repaint with a fresh frame', async () => {
    const {handle, page, child} = showing();
    presenterLiveChanged(live, {...live, version: 1, blackScreen: true});
    await vi.advanceTimersByTimeAsync(1500);
    page?.contents.emit('paint', {texture: texture()});
    child.emitter.emit('message', {type: 'copied', id: 2});
    vi.advanceTimersByTime(1000);
    expect(page?.contents.forcefullyCrashRenderer).not.toHaveBeenCalled();
    expect(mocks.windows).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
    handle.destroy();
  });

  it('ignores audio and stage changes on the audience screen', () => {
    const {handle, page} = showing();
    presenterLiveChanged(live, {...live, version: 1, audioVolume: 0.5});
    presenterLiveChanged(live, {...live, version: 2, stageMessage: 'Stage'});
    expect(vi.getTimerCount()).toBe(0);
    expect(page?.contents.startPainting).not.toHaveBeenCalled();
    handle.destroy();
  });

  it('repaints once and logs recovery only when a new frame is copied', async () => {
    const {handle, child, page, log, fallbacks} = showing();
    presentTransition('main', {kind: 'wipe', sec: 1});
    child.emitter.emit('message', {type: 'frameless', showId: 1});
    await vi.advanceTimersByTimeAsync(500);
    child.emitter.emit('message', {type: 'frameless', showId: 1});
    expect(page?.contents.startPainting).toHaveBeenCalledOnce();
    expect(log.warn).toHaveBeenCalledWith(
      'output presenter transition began without a new frame',
      expect.objectContaining({screen: 'main', recovering: true}),
    );
    page?.contents.emit('paint', {texture: texture()});
    child.emitter.emit('message', {type: 'copied', id: 1});
    expect(log.info).not.toHaveBeenCalledWith(
      'output presenter picture recovered',
      expect.anything(),
    );
    vi.advanceTimersByTime(499);
    child.emitter.emit('message', {type: 'copied', id: 2});
    expect(log.info).toHaveBeenCalledWith(
      'output presenter picture recovered',
      {screen: 'main', taken: 999},
    );
    expect(vi.getTimerCount()).toBe(0);
    expect(fallbacks).toHaveLength(0);
    handle.destroy();
  });

  it('falls back only after the rebuilt page stays silent for 3000 ms', async () => {
    const {handle, child, page, log, fallbacks} = showing();
    child.emitter.emit('message', {type: 'frameless', showId: 1});
    await vi.advanceTimersByTimeAsync(999);
    expect(fallbacks).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(mocks.windows).toHaveLength(2);
    vi.advanceTimersByTime(2999);
    expect(fallbacks).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(log.warn).toHaveBeenCalledWith(
      'output presenter unavailable; using the output window',
      {
        screen: 'main',
        reason:
          'presenter page rebuild timed out after 3000 ms: no new picture',
      },
    );
    expect(page?.destroyed).toBe(true);
    expect(fallbacks[0]?.calls.at(-1)).toBe('showFullScreen');
    vi.advanceTimersByTime(10000);
    const retry = spawned();
    const fresh = mocks.windows.at(-1);
    expect(fresh).not.toBe(page);
    expect(fresh?.options['show']).toBe(false);
    ready(retry);
    fresh?.contents.emit('paint', {texture: texture()});
    retry.emitter.emit('message', {type: 'copied', id: 1});
    expect(fallbacks[0]?.calls.at(-1)).toBe('showFullScreen');
    picture(retry);
    expect(fallbacks[0]?.calls.at(-1)).toBe('destroy');
    handle.destroy();
  });

  it.each(['audience', 'stage', 'broadcast'] as const)(
    'rebuilds a silent %s screen after 2500 ms and accepts its settled picture',
    async kind => {
      const {handle, page, fallbacks, child, log} = showing(kind);
      presentTransition('main', {kind: 'none', sec: 0.1});
      vi.advanceTimersByTime(1499);
      expect(page?.contents.startPainting).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(page?.contents.startPainting).toHaveBeenCalledOnce();
      presentTransition('main', {kind: 'none', sec: 0.1});
      await vi.advanceTimersByTimeAsync(1000);
      expect(page?.destroyed).toBe(true);
      expect(mocks.windows).toHaveLength(2);
      expect(mocks.children).toHaveLength(1);
      expect(mocks.load).toHaveBeenCalledTimes(2);
      const fresh = mocks.windows[1];
      expect(fresh?.contents.setFrameRate).toHaveBeenCalledWith(60);
      expect(fresh?.setContentSize).toHaveBeenCalledWith(1920, 1080);
      expect(log.warn).toHaveBeenCalledWith(
        'output presenter page rebuilt',
        expect.objectContaining({
          screen: 'main',
          reason: 'no new picture',
          paints: {textured: 1, bare: 0, sinceTextured: 2500},
        }),
      );
      const early = texture();
      fresh?.contents.emit('paint', {texture: early});
      expect(early.release).toHaveBeenCalledOnce();
      const stale = texture();
      page?.contents.emit('paint', {texture: stale});
      expect(stale.release).toHaveBeenCalledOnce();
      const contents = handle.previewContents?.();
      if (!contents) throw new Error('Missing replacement page');
      expect(presenterPageReady(contents, false, true)).toBe(false);
      expect(fresh?.contents.startPainting).not.toHaveBeenCalled();
      expect(presenterPageReady(contents, true, true)).toBe(true);
      fresh?.contents.emit('paint', {texture: texture()});
      expect(child.posted.slice(-2)).toEqual([
        {type: 'transition', kind: 'cut'},
        expect.objectContaining({type: 'frame', id: 2, showId: 1}),
      ]);
      vi.advanceTimersByTime(250);
      child.emitter.emit('message', {type: 'copied', id: 2});
      expect(log.info).toHaveBeenCalledWith(
        'output presenter picture recovered',
        {screen: 'main', taken: 250},
      );
      expect(vi.getTimerCount()).toBe(0);
      expect(fallbacks).toHaveLength(0);
      handle.destroy();
    },
  );

  it.each(['hide', 'destroy'] as const)(
    'disposes the replacement on %s',
    async action => {
      const {handle, child, fallbacks} = showing();
      child.emitter.emit('message', {type: 'frameless', showId: 1});
      await vi.advanceTimersByTimeAsync(1000);
      handle[action]();
      expect(mocks.windows.every(page => page.destroyed)).toBe(true);
      // NOTE(0913vision): The stopped utility process has a separate two-second shutdown grace period.
      vi.advanceTimersByTime(2000);
      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(3000);
      expect(fallbacks).toHaveLength(0);
      handle.destroy();
    },
  );

  it('uses the existing reload after a renderer loss and resets after a fresh copy', async () => {
    const {handle, page, child, fallbacks, onRendererGone} = showing();
    const details = {reason: 'crashed', exitCode: 1};
    presentTransition('main', {kind: 'none', sec: 0.1});
    page?.contents.emit('render-process-gone', {}, details);
    expect(onRendererGone).toHaveBeenCalledWith(details);
    await handle.reload();
    expect(mocks.load).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(2500);
    expect(mocks.windows).toHaveLength(1);
    expect(page?.destroyed).toBe(false);
    page?.contents.emit('paint', {texture: texture()});
    child.emitter.emit('message', {type: 'copied', id: 2});
    page?.contents.emit('render-process-gone', {}, details);
    expect(onRendererGone).toHaveBeenCalledTimes(2);
    expect(fallbacks).toHaveLength(0);
    handle.destroy();
  });

  it('falls back on a second renderer loss before recovery', () => {
    const {handle, page, child, fallbacks} = showing();
    const details = {reason: 'crashed', exitCode: 1};
    page?.contents.emit('paint', {texture: texture()});
    page?.contents.emit('render-process-gone', {}, details);
    child.emitter.emit('message', {type: 'copied', id: 2});
    expect(fallbacks).toHaveLength(0);
    expect(mocks.windows).toHaveLength(1);
    page?.contents.emit('render-process-gone', {}, details);
    expect(fallbacks[0]?.calls).toContain('showFullScreen');
    handle.destroy();
  });

  it('leaves no timer or repaint after a healthy change', () => {
    const {handle, child, page} = showing();
    presentTransition('main', {kind: 'none', sec: 0.1});
    page?.contents.emit('paint', {texture: texture()});
    child.emitter.emit('message', {type: 'copied', id: 2});
    presentTransition('other', {kind: 'wipe', sec: 1});
    expect(vi.getTimerCount()).toBe(0);
    expect(page?.contents.startPainting).not.toHaveBeenCalled();
    handle.destroy();
  });

  it('cancels recovery on hide and ignores late reports', () => {
    const {handle, child, page, fallbacks} = showing();
    child.emitter.emit('message', {type: 'frameless', showId: 1});
    handle.hide();
    presentTransition('main', {kind: 'none', sec: 0.1});
    child.emitter.emit('message', {type: 'frameless', showId: 1});
    expect(vi.getTimerCount()).toBe(0);
    expect(page?.contents.startPainting).toHaveBeenCalledOnce();
    expect(fallbacks).toHaveLength(0);
    handle.destroy();
  });

  it('cancels a silent change on destroy', () => {
    const {handle, page, fallbacks} = showing();
    presentTransition('main', {kind: 'none', sec: 0.1});
    handle.destroy();
    vi.advanceTimersByTime(2500);
    expect(page?.contents.startPainting).not.toHaveBeenCalled();
    expect(fallbacks).toHaveLength(0);
  });
});

describe('when a full screen presenter can not go on', () => {
  it('falls back after six monitor flaps when the last presenter has no fresh picture', () => {
    vi.useFakeTimers();
    const {handle, fallbacks, log} = setup();
    handle.showFullScreen(monitor, true);
    spawned();
    const start = Date.now();
    for (const [index, atSeconds] of [0, 4, 9, 14, 20, 28].entries()) {
      handle.prepareForMonitorRemoval();
      handle.showWindowed(null, false);
      vi.advanceTimersByTime(start + atSeconds * 1000 - Date.now());
      mocks.display.scaleFactor = index === 2 ? 1.5 : 1;
      const bounds =
        index === 2 ? {...monitor, width: 853, height: 480} : monitor;
      handle.showFullScreen(bounds, true);
      const child = spawned();
      ready(child);
      child.emitter.emit('message', {type: 'shown'});
      if (index === 2) {
        expect(child.posted[0]?.['bounds']).toMatchObject({
          width: 1280,
          height: 720,
        });
      }
      if (index < 5) vi.advanceTimersByTime(100);
    }

    vi.advanceTimersByTime(5000);

    expect(fallbacks.at(-1)?.calls).toContain('showFullScreen');
    expect(log.warn).toHaveBeenCalledOnce();
    handle.destroy();
  });

  it('corrects a wrong paint at most every 250 ms and sends the recovered frame', async () => {
    vi.useFakeTimers();
    const {handle, log, fallbacks} = setup();
    handle.showFullScreen(monitor, true);
    const child = spawned();
    ready(child);
    const page = mocks.windows[0];
    page?.setSize.mockClear();
    page?.setContentSize.mockClear();
    page?.contents.startPainting.mockClear();
    const painted = {width: 1920, height: 1088};
    const wrong = texture(painted);
    page?.contents.emit('paint', {texture: wrong});
    expect(wrong.release).toHaveBeenCalledOnce();
    expect(page?.setSize).toHaveBeenCalledWith(1920, 1080);
    expect(page?.setContentSize).toHaveBeenCalledWith(1920, 1080);
    expect(page?.setSize).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(249);
    page?.contents.emit('paint', {texture: texture(painted)});
    expect(page?.contents.startPainting).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1);
    page?.contents.emit('paint', {texture: texture(painted)});
    expect(page?.contents.startPainting).toHaveBeenCalledTimes(2);
    expect(page?.setSize).toHaveBeenLastCalledWith(1920, 1072);
    expect(log.warn).toHaveBeenCalledOnce();
    child.emitter.emit('message', {type: 'frameless'});
    expect(log.warn).toHaveBeenCalledWith(
      'output presenter transition began without a new frame',
      expect.objectContaining({
        wrongSize: {count: 3, last: painted},
        pageSize: {width: 1920, height: 1080},
      }),
    );
    expect(log.warn).toHaveBeenCalledWith(
      'output presenter page size corrected',
      {
        screen: 'main',
        painted,
        expected: {width: 1920, height: 1080},
        windowSize: {width: 1920, height: 1080},
        contentSize: {width: 1920, height: 1080},
      },
    );
    page?.contents.emit('paint', {texture: texture()});
    expect(child.posted.some(message => message['type'] === 'frame')).toBe(
      false,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(child.posted.at(-1)).toMatchObject({type: 'frame'});
    expect(log.info).toHaveBeenCalledWith(
      'output presenter page size recovered',
      expect.objectContaining({screen: 'main'}),
    );
    picture(child);
    child.emitter.emit('message', {type: 'copied', id: 1});
    vi.advanceTimersByTime(2000);
    expect(fallbacks).toHaveLength(0);
    handle.destroy();
  });

  it('rebuilds the page after two seconds of wrong paints', () => {
    vi.useFakeTimers();
    const {handle, fallbacks, log} = setup();
    handle.showFullScreen(monitor, true);
    const child = spawned();
    ready(child);
    const page = mocks.windows[0];
    const size = {width: 1920, height: 1088};
    page?.contents.emit('paint', {texture: texture(size)});
    vi.advanceTimersByTime(1999);
    page?.contents.emit('paint', {texture: texture(size)});
    expect(fallbacks).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(log.warn).toHaveBeenCalledWith(
      'output presenter page rebuilt',
      expect.objectContaining({
        screen: 'main',
        reason: 'wrong size',
        wrongSize: {count: 2, last: size},
      }),
    );
    expect(page?.destroyed).toBe(true);
    expect(mocks.windows).toHaveLength(2);
    expect(mocks.children).toHaveLength(1);
    expect(fallbacks).toHaveLength(0);
    handle.destroy();
  });

  it('uses a new frame on a clean replug and rejects a late paint at the old size', () => {
    vi.useFakeTimers();
    const {handle, fallbacks, log} = setup();
    handle.showFullScreen(monitor, true);
    const old = spawned();
    ready(old);
    handle.prepareForMonitorRemoval();
    handle.showWindowed(null, false);
    vi.advanceTimersByTime(300);
    handle.showFullScreen(monitor, true);
    const current = spawned();
    ready(current);
    const stale = texture({width: 853, height: 480});
    const page = mocks.windows.at(-1)?.contents;
    page?.emit('paint', {texture: stale});
    expect(stale.release).toHaveBeenCalledOnce();
    expect(current.posted.some(message => message['type'] === 'frame')).toBe(
      false,
    );

    const fresh = texture();
    page?.emit('paint', {texture: fresh});
    expect(current.posted.at(-1)).toMatchObject({type: 'frame', id: 1});
    old.emitter.emit('message', {type: 'shown', showId: 1});
    current.emitter.emit('message', {type: 'copied', id: 1});
    picture(current);
    vi.advanceTimersByTime(5000);

    expect(fresh.release).toHaveBeenCalledOnce();
    expect(log.warn).toHaveBeenCalledOnce();
    expect(log.warn).toHaveBeenCalledWith(
      'output presenter page size corrected',
      expect.anything(),
    );
    expect(fallbacks.at(-1)?.calls.at(-1)).toBe('destroy');
    handle.destroy();
  });

  it('ignores the previous show and a dropped frame when the refresh rate changes at the same bounds', () => {
    vi.useFakeTimers();
    const {handle, fallbacks} = setup();
    handle.showFullScreen(monitor, true);
    const child = spawned();
    ready(child);
    const page = mocks.windows.at(-1)?.contents;
    page?.emit('paint', {texture: texture()});
    child.emitter.emit('message', {type: 'copied', id: 1});
    picture(child);

    const beforeRecovery = child.posted.length;
    handle.refreshFullScreen?.();
    expect(child.posted).toHaveLength(beforeRecovery);
    expect(mocks.windows).toHaveLength(1);

    mocks.display.displayFrequency = 30;
    handle.refreshFullScreen?.();
    expect(child.posted).toContainEqual(
      expect.objectContaining({type: 'open', openId: 2, hz: 30}),
    );
    child.emitter.emit('message', {type: 'ready', openId: 1});
    page?.emit('paint', {texture: texture()});
    expect(child.posted.at(-1)).toMatchObject({type: 'show', showId: 2});
    ready(child);
    expect(child.posted.at(-1)).toMatchObject({type: 'frame', showId: 2});
    child.emitter.emit('message', {type: 'copied', id: 2});
    child.emitter.emit('message', {type: 'shown', showId: 1});
    vi.advanceTimersByTime(5000);

    expect(fallbacks[0]?.calls).toContain('showFullScreen');
    handle.destroy();
  });

  it('keeps the fallback visible during one timed retry and returns to a working presenter', () => {
    vi.useFakeTimers();
    const {handle, fallbacks, log} = setup();
    handle.showFullScreen(monitor, true);
    ready(spawned());
    vi.advanceTimersByTime(5000);
    const fallback = fallbacks[0];
    expect(fallback?.calls.at(-1)).toBe('showFullScreen');

    vi.advanceTimersByTime(10000);
    expect(mocks.children).toHaveLength(2);
    const retry = spawned();
    ready(retry);
    mocks.windows.at(-1)?.contents.emit('paint', {texture: texture()});
    retry.emitter.emit('message', {type: 'copied', id: 1});
    expect(fallback?.calls.at(-1)).toBe('showFullScreen');
    picture(retry);
    vi.advanceTimersByTime(15000);

    expect(fallback?.calls.at(-1)).toBe('destroy');
    expect(mocks.children).toHaveLength(2);
    expect(log.warn).toHaveBeenCalledOnce();
    handle.destroy();
  });

  it('keeps the fallback after a failed retry and cancels a pending retry when the output is hidden', () => {
    vi.useFakeTimers();
    const {handle, fallbacks} = setup();
    handle.showFullScreen(monitor, true);
    spawned().emitter.emit('message', {type: 'error', message: 'no device'});
    vi.advanceTimersByTime(10000);
    spawned().emitter.emit('message', {type: 'error', message: 'no device'});
    vi.advanceTimersByTime(10000);
    expect(mocks.children).toHaveLength(2);
    expect(fallbacks[0]?.calls.at(-1)).toBe('showFullScreen');

    handle.hide();
    handle.showFullScreen(monitor, true);
    spawned().emitter.emit('message', {type: 'error', message: 'no device'});
    handle.hide();
    vi.advanceTimersByTime(10000);
    expect(mocks.children).toHaveLength(3);
    expect(fallbacks.at(-1)?.calls.at(-1)).toBe('hide');
    handle.destroy();
  });

  it('falls back when the presenter does not start in time', () => {
    vi.useFakeTimers();
    const {handle, fallbacks} = setup();
    handle.showFullScreen(monitor, true);
    spawned();
    vi.advanceTimersByTime(4999);
    expect(fallbacks).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(fallbacks[0]?.calls).toContain('showFullScreen');
    handle.destroy();
  });

  it('falls back when a shown presenter gets no picture in time, and stays when one comes', () => {
    vi.useFakeTimers();
    const silent = setup();
    silent.handle.showFullScreen(monitor, true);
    ready(spawned());
    vi.advanceTimersByTime(5000);
    expect(silent.fallbacks[0]?.calls).toContain('showFullScreen');
    silent.handle.destroy();

    const painting = setup();
    painting.handle.showFullScreen(monitor, true);
    const child = spawned();
    ready(child);
    mocks.windows.at(-1)?.contents.emit('paint', {texture: texture()}, {});
    child.emitter.emit('message', {type: 'copied', id: 1});
    picture(child);
    vi.advanceTimersByTime(5000);
    expect(painting.fallbacks).toHaveLength(0);
    painting.handle.destroy();
  });

  it('falls back when the presenter process exits', () => {
    const {handle, fallbacks} = setup();
    handle.showFullScreen(monitor, true);
    spawned().emitter.emit('exit', 3);
    expect(fallbacks[0]?.calls).toContain('showFullScreen');
    handle.destroy();
  });

  it('releases a frame painted after it was closed', () => {
    const {handle} = setup();
    handle.showFullScreen(monitor, true);
    spawned();
    const contents = mocks.windows[0]?.contents;
    handle.destroy();
    const late = texture();
    contents?.emit('paint', {texture: late}, {});
    expect(late.release).toHaveBeenCalledOnce();
  });
});

describe('a full screen presenter on and off the top, and its preview', () => {
  it('tells the presenter to stay on top or not, and to hide', () => {
    const {handle} = setup();
    handle.showFullScreen(monitor, true);
    const child = spawned();
    handle.setAlwaysOnTop(false);
    handle.hide();
    expect(child.posted.slice(-2)).toEqual([
      {type: 'top', topmost: false},
      {type: 'hide'},
    ]);
    handle.destroy();
  });

  it('mirrors the shown presenter to the preview until it hides', () => {
    const frames: Array<Uint8Array | null> = [];
    const available: boolean[] = [];
    const unsubscribe = subscribeNativeMirror(
      'main',
      frame => frames.push(frame),
      shown => available.push(shown),
    );
    const {handle, log} = setup();
    handle.showFullScreen(monitor, true);
    const child = spawned();
    picture(child);
    expect(available.at(-1)).toBe(true);
    expect(child.posted.at(-1)).toEqual({type: 'mirror', enabled: true});

    const frame = new Uint8Array(640 * 360 * 4);
    child.emitter.emit('message', {type: 'mirror-frame', frame});
    expect(frames.at(-1)).toBe(frame);
    child.emitter.emit('message', {
      type: 'mirror-frame',
      frame: new Uint8Array(4),
    });
    expect(child.posted.at(-1)).toEqual({type: 'mirror-ack'});

    handle.hide();
    expect(available.at(-1)).toBe(false);
    expect(frames.at(-1)).toBeNull();

    child.emitter.emit('message', {type: 'shown'});
    child.emitter.emit('message', {type: 'mirror-error', message: 'no copy'});
    expect(log.warn).toHaveBeenCalledWith(
      'presenter preview unavailable',
      'no copy',
    );
    unsubscribe();
    handle.destroy();
  });

  it('logs each transition the presenter ran', () => {
    const {handle, log} = setup();
    handle.showFullScreen(monitor, true);
    spawned().emitter.emit('message', {
      type: 'transitioned',
      kind: 'wipe',
      frames: 60,
    });
    expect(log.info).toHaveBeenCalledWith('output presenter transition', {
      screen: 'main',
      type: 'transitioned',
      kind: 'wipe',
      frames: 60,
    });
    handle.destroy();
  });
});

describe('a presented output in the other placements', () => {
  it('prepares a window placement on the output window, and a capture shows there', () => {
    const {handle, fallbacks} = setup();
    handle.prepare(monitor, 'window');
    expect(mocks.windows).toHaveLength(0);
    expect(fallbacks[0]?.calls).toEqual(['configure', 'prepare']);
    handle.showCapture(monitor, false);
    expect(fallbacks[0]?.calls).toContain('showCapture');
    handle.destroy();
  });

  it('brings the presenter to the top at its last placement, or the output window to the front', () => {
    const {handle, fallbacks} = setup();
    handle.showFullScreen(monitor, false);
    const child = spawned();
    handle.bringToFront();
    expect(child.posted.at(-1)).toEqual({type: 'top', topmost: false});
    handle.showWindowed(null, false);
    handle.bringToFront();
    expect(fallbacks[0]?.calls).toContain('bringToFront');
    handle.destroy();
  });

  it('sends the calls of a window to what draws now: the presenter in full screen, the output window otherwise', async () => {
    const {handle, fallbacks} = setup();
    handle.showFullScreen(monitor, false);
    const child = spawned();
    const page = mocks.windows[0];
    handle.setAlwaysOnTop(true);
    expect(child.posted.at(-1)).toEqual({type: 'top', topmost: true});
    expect(handle.bounds()).toEqual(monitor);
    expect(handle.previewContents?.()).toBe(page?.contents);
    handle.crashRenderer();
    expect(page?.contents.forcefullyCrashRenderer).toHaveBeenCalledOnce();

    handle.showWindowed(null, false);
    const window = fallbacks[0];
    handle.setAlwaysOnTop(true);
    handle.requestFrame();
    handle.crashRenderer();
    await handle.reload();
    await handle.ping();
    expect(handle.bounds()).toBeNull();
    expect(window?.calls).toEqual(
      expect.arrayContaining([
        'setAlwaysOnTop',
        'requestFrame',
        'crashRenderer',
      ]),
    );
    handle.destroy();
    expect(handle.previewContents?.()).toBeNull();
  });

  it('falls back once however often the presenter fails, and opens no window for an output not yet shown', () => {
    const shown = setup();
    shown.handle.showFullScreen(monitor, false);
    const child = spawned();
    child.emitter.emit('message', {type: 'error', message: 'no device'});
    child.emitter.emit('message', {type: 'error', message: 'no device'});
    expect(shown.log.warn).toHaveBeenCalledOnce();
    expect(shown.fallbacks).toHaveLength(1);
    shown.handle.destroy();

    const prepared = setup();
    prepared.handle.prepare(monitor, 'fullscreen');
    spawned().emitter.emit('message', {type: 'error', message: 'no device'});
    expect(prepared.log.warn).toHaveBeenCalledOnce();
    expect(prepared.fallbacks).toHaveLength(0);
    prepared.handle.destroy();
  });

  it('gives the size of what draws now, or the screen resolution before anything does', () => {
    const {handle} = setup();
    expect(handle.contentSize()).toEqual({width: 1920, height: 1080});
    handle.showFullScreen(monitor, true);
    expect(handle.contentSize()).toEqual({
      width: monitor.width,
      height: monitor.height,
    });
    handle.configure({...screen, name: '회중'});
    handle.destroy();
  });
});
