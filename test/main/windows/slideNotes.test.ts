import type {
  BrowserWindowConstructorOptions,
  HandlerDetails,
  WindowOpenHandlerResponse,
} from 'electron';
import {beforeEach, expect, it, vi} from 'vitest';
import {
  NOTES_CHILD_NAME,
  slideNotesEndpoints as endpoints,
} from '@contracts/ipc/slideNotes';
import type {WindowMode} from '@main/base/renderers/windowMode';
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
      setWindowOpenHandler:
        vi.fn<
          (
            handler: (details: HandlerDetails) => WindowOpenHandlerResponse,
          ) => void
        >(),
      on: vi.fn<
        (event: string, listener: (win: NotesWindow) => void) => void
      >(),
      once: vi.fn(),
      removeListener: vi.fn(),
      isDestroyed: () => this.isDestroyed(),
    };
    readonly showInactive = vi.fn();
    readonly moveTop = vi.fn();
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
) {
  let saved = placement;
  const setNotesWindow = vi.fn(
    (value: NonNullable<AppConfig['notesWindow']>) => {
      saved = value;
    },
  );
  const attachTool = vi.fn();
  const debug = vi.fn();
  const stop = registerSlideNotes({
    zoom: {attachTool},
    config: {
      get notesWindow() {
        return saved;
      },
      setNotesWindow,
    },
    log: {...recordingLogger(), debug},
    mode,
    isControlWindow: win => win.webContents.id === control.webContents.id,
  });
  ipc.send(
    endpoints.dockZone,
    {x: 1000, y: 100, width: 200, height: 600},
    control.webContents,
  );
  const allow = control.webContents.setWindowOpenHandler.mock.calls[0]?.[0];
  if (!allow) throw new Error('Missing notes open handler');
  const details: HandlerDetails = {
    url: 'about:blank',
    frameName: NOTES_CHILD_NAME,
    features: '',
    disposition: 'new-window',
    referrer: {url: '', policy: 'default'},
  };
  const open = () => {
    const result = allow(details);
    if (result.action !== 'allow') throw new Error('Notes child denied');
    const notes = new NotesWindow(result.overrideBrowserWindowOptions ?? {});
    const listener = control.webContents.on.mock.calls.find(
      ([event]) => event === 'did-create-window',
    )?.[1];
    if (!listener) throw new Error('Missing child listener');
    listener(notes);
    return notes;
  };
  return {setNotesWindow, stop, allow, details, open, attachTool, debug};
}

const grab = {offset: {x: 30, y: 12}, threshold: 1000};
const outside = {x: 510, y: 330};
const inside = {x: -400, y: 350};

it('keeps launch free of a notes renderer and allows only one named blank child', () => {
  const {allow, details, open, attachTool, stop} = setup();
  expect(opened).toEqual([control]);
  expect(attachTool).not.toHaveBeenCalled();
  for (const change of [
    {url: 'https://example.org'},
    {frameName: 'other'},
    {features: 'noopener'},
  ]) {
    expect(allow({...details, ...change})).toEqual({action: 'deny'});
  }
  const notes = open();
  expect(notes.options).toMatchObject({
    frame: false,
    show: false,
    backgroundColor: '#1c1c1c',
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  expect(notes.options.webPreferences).not.toHaveProperty('preload');
  expect(attachTool).toHaveBeenCalledWith(notes.webContents);
  expect(allow(details)).toEqual({action: 'deny'});
  stop();
});

it('positions at the grab offset and raises the window only after the control reports a painted portal', () => {
  const {open, stop, debug} = setup();
  const now = vi.spyOn(Date, 'now').mockReturnValue(1050);
  const notes = open();
  const source = control.webContents;
  ipc.send(endpoints.beginTearOff, grab, source);
  ipc.send(endpoints.drag, {phase: 'move', point: outside}, source);
  expect(notes.setPosition).toHaveBeenLastCalledWith(-434, 338);
  ipc.send(endpoints.ready, undefined, notes.webContents);
  expect(notes.showInactive).not.toHaveBeenCalled();
  ipc.send(endpoints.ready, undefined, source);
  expect(notes.showInactive).toHaveBeenCalledOnce();
  expect(notes.moveTop).toHaveBeenCalledOnce();
  expect(debug).toHaveBeenCalledWith('Slide notes drag threshold', {
    time: 1000,
  });
  expect(debug).toHaveBeenCalledWith('Slide notes shown', {
    time: 1050,
    elapsedMs: 50,
  });
  now.mockRestore();
  stop();
});

it('follows the pointer, remembers an outside drop, and docks the same window after the dock paints', () => {
  const {open, stop, setNotesWindow} = setup(undefined, 'offscreen');
  const notes = open();
  const source = control.webContents;
  vi.spyOn(source, 'getZoomFactor').mockReturnValue(1.5);
  ipc.send(endpoints.beginTearOff, grab, source);
  ipc.send(endpoints.drag, {phase: 'move', point: outside}, source);
  expect(notes.setPosition).toHaveBeenLastCalledWith(465, 312);
  ipc.send(endpoints.ready, undefined, source);
  const point = {x: 620, y: 360};
  ipc.send(endpoints.drag, {phase: 'move', point}, source);
  expect(notes.setPosition).toHaveBeenLastCalledWith(575, 342);
  expect(setNotesWindow).not.toHaveBeenCalled();
  ipc.send(endpoints.drag, {phase: 'drop', point}, source);
  expect(setNotesWindow).toHaveBeenCalledOnce();
  ipc.send(endpoints.pin, true, source);
  expect(setNotesWindow).toHaveBeenLastCalledWith(
    expect.objectContaining({alwaysOnTop: true}),
  );
  vi.mocked(source.getZoomFactor).mockReturnValue(1);
  ipc.send(endpoints.drag, {phase: 'start', point}, source);
  ipc.send(endpoints.drag, {phase: 'move', point: inside}, source);
  expect(source.send).toHaveBeenLastCalledWith(
    endpoints.dockHover.channel,
    true,
  );
  ipc.send(endpoints.drag, {phase: 'drop', point: inside}, source);
  expect(source.send).toHaveBeenCalledWith(endpoints.redock.channel, true);
  expect(notes.isDestroyed()).toBe(false);
  ipc.send(endpoints.dockedReady, undefined, source);
  expect(notes.isDestroyed()).toBe(true);
  expect(opened).toHaveLength(2);
  stop();
});

it.each(['cancel', 'drop'] as const)(
  'redocks on %s before paint without saving or showing',
  phase => {
    const {open, stop, setNotesWindow} = setup(undefined, 'offscreen');
    const notes = open();
    const source = control.webContents;
    ipc.send(endpoints.beginTearOff, grab, source);
    ipc.send(endpoints.drag, {phase: 'move', point: inside}, source);
    ipc.send(
      endpoints.drag,
      {phase, point: phase === 'cancel' ? outside : inside},
      source,
    );
    expect(notes.isDestroyed()).toBe(true);
    expect(setNotesWindow).not.toHaveBeenCalled();
    expect(source.send).toHaveBeenCalledWith(endpoints.redock.channel, true);
    stop();
  },
);

it('releases the child on either close order without replenishing it', () => {
  const {open, stop} = setup();
  const first = open();
  first.close();
  expect(control.webContents.send).toHaveBeenLastCalledWith(
    endpoints.redock.channel,
    true,
  );
  expect(opened).toHaveLength(2);
  const second = open();
  control.close();
  expect(second.isDestroyed()).toBe(true);
  expect(opened).toHaveLength(3);
  stop();
});
