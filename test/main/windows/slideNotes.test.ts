import type {BrowserWindowConstructorOptions} from 'electron';
import {beforeEach, expect, it, vi} from 'vitest';
import {slideNotesEndpoints as endpoints} from '@contracts/ipc/slideNotes';
import {windowEndpoints} from '@contracts/ipc/window';
import type {WindowMode} from '@main/base/renderers/windowMode';
import {IpcHost} from '@main/base/ipcHost';
import {registerToolWindowChannels} from '@main/base/renderers/toolWindow';
import type {AppConfig} from '@core/schema/app/appConfig';
import {recordingLogger} from '@fixtures/main/displays/testing';
import {registerSlideNotes} from '@main/windows/slideNotes';

const ipc = await vi.hoisted(async () =>
  (await import('@fixtures/main/base/mockIpcMain')).mockIpcMain(),
);

const {area, opened, NotesWindow} = await vi.hoisted(async () => {
  const {EventEmitter} = await import('node:events');
  const area = {x: -1600, y: 0, width: 1600, height: 900};
  const opened: NotesWindow[] = [];

  class NotesWindow extends EventEmitter {
    readonly webContents = {
      id: opened.length + 1,
      send: vi.fn(),
      getZoomFactor: () => 1,
      on: vi.fn(),
      once: vi.fn(),
      removeListener: vi.fn(),
      isDestroyed: () => this.isDestroyed(),
    };
    readonly showInactive = vi.fn();
    readonly isMinimized = vi.fn(() => false);
    readonly isVisible = vi.fn(() => true);
    readonly focus = vi.fn();
    private destroyed = false;
    private position: [number, number];

    constructor(readonly options: BrowserWindowConstructorOptions) {
      super();
      this.position = [options.x ?? 0, options.y ?? 0];
      opened.push(this);
    }

    static fromWebContents(contents: NotesWindow['webContents']) {
      return opened.find(win => win.webContents === contents) ?? null;
    }

    readonly removeMenu = vi.fn();
    readonly getBounds = () => ({x: -1450, y: 50, width: 1300, height: 760});
    readonly getContentBounds = this.getBounds;
    readonly getPosition = (): [number, number] => this.position;
    readonly setPosition = vi.fn((x: number, y: number) => {
      this.position = [x, y];
    });
    readonly setBounds = vi.fn(({x, y}: {x: number; y: number}) => {
      this.position = [x, y];
    });
    readonly setSkipTaskbar = vi.fn();
    static getAllWindows = () => opened;
    readonly setOpacity = vi.fn();
    readonly setAlwaysOnTop = vi.fn();
    readonly getNormalBounds = vi.fn(this.getBounds);
    readonly isDestroyed = () => this.destroyed;

    close(): void {
      this.emit('close');
      this.destroy();
    }

    destroy(): void {
      this.destroyed = true;
      this.emit('closed');
    }
  }

  return {area, opened, NotesWindow};
});

let control: InstanceType<typeof NotesWindow>;

vi.mock('electron', () => ({
  BrowserWindow: NotesWindow,
  screen: {
    getCursorScreenPoint: () => ({x: -404, y: 350}),
    getDisplayMatching: () => ({workArea: area}),
    getDisplayNearestPoint: ({x}: {readonly x: number}) => ({
      workArea: x < 0 ? area : {...area, x: 0},
    }),
  },
  ipcMain: ipc.ipcMain,
}));

vi.mock('@main/base/renderers/page', () => ({
  blockNavigation: vi.fn(),
  startLoading: vi.fn(async () => undefined),
}));

beforeEach(() => {
  ipc.reset();
  opened.length = 0;
  control = new NotesWindow({});
});

function setup(
  placement?: AppConfig['notesWindow'],
  mode: WindowMode = 'normal',
  idle = Promise.resolve(false),
) {
  let saved = placement;
  const setNotesWindow = vi.fn(
    (value: NonNullable<AppConfig['notesWindow']>) => {
      saved = value;
    },
  );
  const stop = registerSlideNotes({
    idle,
    config: {
      get notesWindow() {
        return saved;
      },
      setNotesWindow,
    },
    log: recordingLogger(),
    mode,
    isControlWindow: win => win.webContents.id === control.webContents.id,
  });
  return {setNotesWindow, stop};
}

it('opens a single window, publishes both cues privately, and redocks on close', async () => {
  const {stop} = setup();
  const other = new NotesWindow({});
  const cues = {current: 'Current cue', next: 'Next cue'};
  const empty = {current: null, next: null};
  ipc.send(endpoints.open, undefined, other.webContents);
  expect(opened).toHaveLength(2);

  ipc.send(endpoints.set, cues, control.webContents);
  ipc.send(endpoints.open, undefined, control.webContents);
  const notes = opened[2];
  if (notes === undefined) throw new Error('Notes window was not opened');
  expect(control.webContents.send).not.toHaveBeenCalled();
  ipc.send(endpoints.ready, undefined, other.webContents);
  expect(control.webContents.send).not.toHaveBeenCalled();
  ipc.send(endpoints.ready, undefined, notes.webContents);
  expect(notes.showInactive).toHaveBeenCalledOnce();
  ipc.send(endpoints.open, undefined, control.webContents);
  expect(opened).toHaveLength(3);
  expect(notes.focus).toHaveBeenCalledOnce();
  expect(control.webContents.send).toHaveBeenLastCalledWith(
    endpoints.detachedChanged.channel,
    true,
  );
  expect(
    await ipc.invoke(endpoints.detached, undefined, control.webContents),
  ).toBe(true);
  expect(await ipc.invoke(endpoints.get, undefined, notes.webContents)).toEqual(
    cues,
  );
  expect(await ipc.invoke(endpoints.get, undefined, other.webContents)).toEqual(
    empty,
  );

  ipc.send(
    endpoints.set,
    {current: 'Unauthorized', next: null},
    other.webContents,
  );
  ipc.send(
    endpoints.set,
    {current: cues.current, next: 'Changed next cue'},
    control.webContents,
  );
  expect(notes.webContents.send).toHaveBeenCalledExactlyOnceWith(
    endpoints.changed.channel,
    {current: cues.current, next: 'Changed next cue'},
  );
  notes.close();
  expect(control.webContents.send).toHaveBeenLastCalledWith(
    endpoints.detachedChanged.channel,
    false,
  );
  expect(
    await ipc.invoke(endpoints.detached, undefined, control.webContents),
  ).toBe(false);
  stop();
  expect(ipc.open()).toBe(0);
});

it('clamps unreachable bounds and reopens at the last recorded move and size', () => {
  const {setNotesWindow, stop} = setup({
    x: -3000,
    y: -400,
    width: 1900,
    height: 140,
    maximized: false,
  });
  ipc.send(endpoints.open, undefined, control.webContents);
  const notes = opened[1];
  if (notes === undefined) throw new Error('Notes window was not opened');
  expect(notes.options).toMatchObject({
    x: -1600,
    y: 0,
    width: 1600,
    height: 180,
  });

  const bounds = {x: -900, y: 110, width: 550, height: 370};
  notes.getNormalBounds.mockReturnValue(bounds);
  notes.emit('moved');
  expect(setNotesWindow).toHaveBeenLastCalledWith({
    ...bounds,
    maximized: false,
  });
  notes.close();
  ipc.send(endpoints.open, undefined, control.webContents);
  expect(opened[2]?.options).toMatchObject(bounds);
  stop();
});

it('uses the release display and waits for the destination to paint before each handoff', async () => {
  const {stop} = setup(undefined, 'offscreen');
  try {
    ipc.send(endpoints.tearOff, {x: 500, y: 320}, control.webContents);
    const notes = opened[1];
    if (notes === undefined) throw new Error('Notes window was not opened');
    expect(notes.setBounds).toHaveBeenCalledWith({
      x: 484,
      y: 304,
      width: 480,
      height: 360,
    });
    expect(
      await ipc.invoke(endpoints.detached, undefined, control.webContents),
    ).toBe(false);

    ipc.send(endpoints.ready, undefined, notes.webContents);
    expect(
      await ipc.invoke(endpoints.detached, undefined, control.webContents),
    ).toBe(true);

    ipc.send(
      endpoints.dockZone,
      {x: 1000, y: 100, width: 200, height: 600},
      control.webContents,
    );
    ipc.send(
      endpoints.drag,
      {phase: 'start', point: {x: 510, y: 330}},
      notes.webContents,
    );
    const point = {x: -400, y: 350};
    ipc.send(endpoints.drag, {phase: 'move', point}, notes.webContents);
    expect(control.webContents.send).toHaveBeenLastCalledWith(
      endpoints.dockHover.channel,
      true,
    );
    expect(notes.setPosition).toHaveBeenLastCalledWith(-426, 324);
    expect(
      await ipc.invoke(endpoints.detached, undefined, control.webContents),
    ).toBe(true);

    ipc.send(endpoints.drag, {phase: 'drop', point}, notes.webContents);
    expect(
      await ipc.invoke(endpoints.detached, undefined, control.webContents),
    ).toBe(false);
    expect(notes.isDestroyed()).toBe(false);
    ipc.send(endpoints.dockedReady, undefined, notes.webContents);
    expect(notes.isDestroyed()).toBe(false);
    ipc.send(endpoints.dockedReady, undefined, control.webContents);
    expect(notes.isDestroyed()).toBe(true);
  } finally {
    stop();
  }
});

it('moves a tear-off at its grab offset while held and restores the dock on cancel', async () => {
  const {setNotesWindow, stop} = setup(undefined, 'offscreen');
  const source = control.webContents;
  const offset = {x: 30, y: 12};
  ipc.send(
    endpoints.dockZone,
    {x: 1000, y: 100, width: 200, height: 600},
    source,
  );
  const detached = () => ipc.invoke(endpoints.detached, undefined, source);
  try {
    ipc.send(endpoints.beginTearOff, offset, source);
    ipc.send(
      endpoints.drag,
      {phase: 'start', point: {x: -400, y: 350}},
      source,
    );
    const notes = opened[1];
    if (notes === undefined) throw new Error('Notes window was not prepared');
    ipc.send(endpoints.ready, undefined, notes.webContents);
    ipc.send(endpoints.drag, {phase: 'move', point: {x: -403, y: 350}}, source);
    expect(await detached()).toBe(false);
    expect(notes.setPosition).not.toHaveBeenCalled();

    ipc.send(endpoints.drag, {phase: 'move', point: {x: -404, y: 350}}, source);
    expect(await detached()).toBe(true);
    expect(notes.setPosition).toHaveBeenLastCalledWith(-434, 338);
    ipc.send(endpoints.drag, {phase: 'move', point: {x: -400, y: 400}}, source);
    expect(notes.setPosition).toHaveBeenLastCalledWith(-430, 388);
    expect(
      control.webContents.send.mock.calls.filter(
        ([channel]) => channel === endpoints.detachedChanged.channel,
      ),
    ).toEqual([[endpoints.detachedChanged.channel, true]]);
    expect(control.webContents.send).toHaveBeenCalledWith(
      endpoints.dockHover.channel,
      true,
    );
    expect(await detached()).toBe(true);

    ipc.send(
      endpoints.drag,
      {phase: 'cancel', point: {x: -400, y: 400}},
      source,
    );
    expect(await detached()).toBe(false);
    expect(notes.isDestroyed()).toBe(false);
    ipc.send(endpoints.dockedReady, undefined, source);
    expect(notes.isDestroyed()).toBe(true);
    expect(setNotesWindow).not.toHaveBeenCalled();
  } finally {
    stop();
  }
});

it('keeps the last drag position and waits for the first ready frame on a quick drop', async () => {
  const pinHost = new IpcHost(recordingLogger());
  registerToolWindowChannels(pinHost);
  const {setNotesWindow, stop} = setup(
    {
      x: -650,
      y: 30,
      width: 480,
      height: 360,
      maximized: false,
      alwaysOnTop: true,
    },
    'offscreen',
  );
  const source = control.webContents;
  ipc.send(
    endpoints.dockZone,
    {x: 1000, y: 100, width: 200, height: 600},
    source,
  );
  try {
    ipc.send(endpoints.beginTearOff, {x: 30, y: 12}, source);
    const first = opened[1];
    ipc.send(endpoints.drag, {phase: 'drop', point: {x: -400, y: 350}}, source);
    expect(first?.isDestroyed()).toBe(false);
    expect(setNotesWindow).not.toHaveBeenCalled();

    ipc.send(endpoints.beginTearOff, {x: 30, y: 12}, source);
    const notes = opened[1];
    if (notes === undefined) throw new Error('Notes window was not prepared');
    ipc.send(
      endpoints.drag,
      {phase: 'start', point: {x: -400, y: 350}},
      source,
    );
    ipc.send(endpoints.drag, {phase: 'move', point: {x: -550, y: 350}}, source);
    expect(notes.setPosition).not.toHaveBeenCalled();
    ipc.send(endpoints.drag, {phase: 'drop', point: {x: -500, y: 400}}, source);
    expect(await ipc.invoke(endpoints.detached, undefined, source)).toBe(false);
    expect(notes.setPosition).toHaveBeenLastCalledWith(-530, 388);
    ipc.send(endpoints.ready, undefined, notes.webContents);
    expect(await ipc.invoke(endpoints.detached, undefined, source)).toBe(true);
    expect(notes.isDestroyed()).toBe(false);
    expect(setNotesWindow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({alwaysOnTop: true}),
    );
    expect(
      ipc.answer(windowEndpoints.toolAlwaysOnTop, undefined, notes.webContents),
    ).toBe(true);
    expect(notes.setAlwaysOnTop).not.toHaveBeenCalled();

    ipc.send(endpoints.dock, undefined, notes.webContents);
    ipc.send(endpoints.dockedReady, undefined, source);
    ipc.send(endpoints.beginTearOff, {x: 30, y: 12}, source);
    const reopened = opened[2];
    if (reopened === undefined) {
      throw new Error('Notes window was not reopened');
    }
    expect(
      ipc.answer(
        windowEndpoints.toolAlwaysOnTop,
        undefined,
        reopened.webContents,
      ),
    ).toBe(true);
  } finally {
    stop();
    pinHost.close();
  }
});

it('shows a delayed pull at the latest point and docks on release inside the sidebar', async () => {
  const {stop, setNotesWindow} = setup(undefined, 'offscreen');
  const source = control.webContents;
  try {
    ipc.send(
      endpoints.dockZone,
      {x: 1000, y: 100, width: 200, height: 600},
      source,
    );
    ipc.send(endpoints.beginTearOff, {x: 30, y: 12}, source);
    const notes = opened[1];
    if (!notes) throw Error('Missing notes');
    ipc.send(
      endpoints.drag,
      {phase: 'start', point: {x: -400, y: 350}},
      source,
    );
    ipc.send(endpoints.drag, {phase: 'move', point: {x: -392, y: 350}}, source);
    ipc.send(endpoints.drag, {phase: 'move', point: {x: -380, y: 360}}, source);
    expect(notes.setPosition).not.toHaveBeenCalled();
    expect(await ipc.invoke(endpoints.detached, undefined, source)).toBe(false);
    ipc.send(endpoints.ready, undefined, notes.webContents);
    expect(notes.setPosition).toHaveBeenCalledExactlyOnceWith(-410, 348);
    expect(await ipc.invoke(endpoints.detached, undefined, source)).toBe(true);
    ipc.send(endpoints.drag, {phase: 'drop', point: {x: -380, y: 360}}, source);
    expect(await ipc.invoke(endpoints.detached, undefined, source)).toBe(false);
    expect(setNotesWindow).not.toHaveBeenCalled();
    ipc.send(endpoints.dockedReady, undefined, source);
    expect(notes.isDestroyed()).toBe(true);
  } finally {
    stop();
  }
});

it('warms one hidden window after idle and reveals it on the threshold move', async () => {
  vi.useFakeTimers();
  const {stop, setNotesWindow} = setup(
    undefined,
    'normal',
    Promise.resolve(true),
  );
  const source = control.webContents;
  try {
    expect(opened).toHaveLength(1);
    await vi.runOnlyPendingTimersAsync();
    const notes = opened[1];
    if (!notes) throw Error('Missing warm window');
    ipc.send(endpoints.ready, undefined, notes.webContents);
    expect(notes.options.show).toBe(false);
    expect(notes.setSkipTaskbar).toHaveBeenCalledWith(true);
    expect(notes.showInactive).not.toHaveBeenCalled();
    expect(notes.focus).not.toHaveBeenCalled();
    ipc.send(
      endpoints.dockZone,
      {x: 1000, y: 100, width: 200, height: 600},
      source,
    );
    ipc.send(endpoints.beginTearOff, {x: 30, y: 12}, source);
    ipc.send(
      endpoints.drag,
      {phase: 'start', point: {x: -400, y: 350}},
      source,
    );
    ipc.send(endpoints.drag, {phase: 'move', point: {x: -403, y: 350}}, source);
    expect(notes.showInactive).not.toHaveBeenCalled();
    ipc.send(endpoints.drag, {phase: 'move', point: {x: -404, y: 350}}, source);
    expect(notes.showInactive).toHaveBeenCalledOnce();
    expect(notes.setSkipTaskbar).toHaveBeenLastCalledWith(false);
    expect(notes.setPosition).toHaveBeenCalledWith(-434, 338);
    expect(opened).toHaveLength(2);
    notes.close();
    await vi.runOnlyPendingTimersAsync();
    expect(opened).toHaveLength(3);
    expect(setNotesWindow).not.toHaveBeenCalled();
    control.close();
    expect(opened[2]?.isDestroyed()).toBe(true);
    await vi.runOnlyPendingTimersAsync();
    expect(opened).toHaveLength(3);
  } finally {
    stop();
    vi.useRealTimers();
  }
});

it('keeps a hidden window on click and cancels a pending pull before paint', () => {
  const {stop} = setup();
  const source = control.webContents;
  try {
    ipc.send(
      endpoints.dockZone,
      {x: 1000, y: 100, width: 200, height: 600},
      source,
    );
    const start = {x: -400, y: 350};
    const press = () => {
      ipc.send(endpoints.beginTearOff, {x: 30, y: 12}, source);
      ipc.send(endpoints.drag, {phase: 'start', point: start}, source);
    };
    press();
    ipc.send(endpoints.drag, {phase: 'drop', point: start}, source);
    press();
    const notes = opened[1];
    if (!notes) throw Error('Missing notes');
    expect(opened).toHaveLength(2);
    const point = {x: -404, y: 350};
    ipc.send(endpoints.drag, {phase: 'move', point}, source);
    ipc.send(endpoints.drag, {phase: 'cancel', point}, source);
    expect(source.send).toHaveBeenLastCalledWith(
      endpoints.detachedChanged.channel,
      false,
    );
    ipc.send(endpoints.ready, undefined, notes.webContents);
    expect(notes.showInactive).not.toHaveBeenCalled();
    stop();
    expect(notes.isDestroyed()).toBe(true);
  } finally {
    stop();
  }
});
