import {
  BrowserWindow,
  screen,
  type BrowserWindowConstructorOptions,
  type Point,
  type Rectangle,
  type Size,
  type WebContents,
} from 'electron';
import {windowEndpoints} from '@contracts/ipc/window';
import type {Caller, IpcHost} from '../ipcHost';
import type {Logger} from '../log';
import {blockNavigation, startLoading, type PageRequest} from './page';
import {APP_PAGE, SANDBOXED_PAGE} from './pagePreferences';
import {appIconPath} from './appIcon';
import {overlapsPinnedOutput, watchPinnedOutputBounds} from './pinnedOutputs';
import {
  discardTestFrames,
  windowTestOptions,
  type WindowMode,
} from './windowMode';

interface SavedToolWindowPlacement extends Rectangle {
  readonly alwaysOnTop?: boolean;
}

interface ToolWindowPlacement {
  readonly saved?: SavedToolWindowPlacement | undefined;
  readonly initialSize: Size;
  readonly minimumSize: Size;
  readonly anchor?:
    {readonly displayPoint: Point; readonly origin: Point} | undefined;
  readonly fallbackWhenOffscreen?: boolean;
}

export interface ToolWindowOptions extends ToolWindowPlacement {
  readonly backgroundColor?: string;
  readonly title: string;
  readonly mode: WindowMode;
  readonly remember: (placement: SavedToolWindowPlacement) => void;
}

interface ToolWindowPin {
  get(): boolean;
  set(value: boolean): void;
}

const pins = new WeakMap<WebContents, ToolWindowPin>();

/** Handles pin calls from the main frame of a shared tool window. */
export function registerToolWindowChannels(ipc: IpcHost): void {
  const pinFor = ({
    contents,
    isMainFrame,
  }: Caller): ToolWindowPin | undefined =>
    isMainFrame ? pins.get(contents) : undefined;
  ipc.query(
    windowEndpoints.toolAlwaysOnTop,
    caller => pinFor(caller)?.get() ?? false,
  );
  ipc.message(windowEndpoints.setToolAlwaysOnTop, (value, caller) =>
    pinFor(caller)?.set(value),
  );
}

function intersects(a: Rectangle, b: Rectangle): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

function toolWindowBounds(
  control: Rectangle,
  {
    saved,
    initialSize,
    minimumSize,
    anchor,
    fallbackWhenOffscreen,
  }: ToolWindowPlacement,
) {
  const location =
    fallbackWhenOffscreen &&
    saved !== undefined &&
    !screen.getAllDisplays().some(display => intersects(saved, display.bounds))
      ? undefined
      : saved;
  const area = (
    anchor === undefined
      ? screen.getDisplayMatching(location ?? control)
      : screen.getDisplayNearestPoint(anchor.displayPoint)
  ).workArea;
  const origin = anchor?.origin ??
    location ?? {
      x: control.x + control.width,
      y: control.y,
    };
  const minWidth = Math.min(minimumSize.width, area.width);
  const minHeight = Math.min(minimumSize.height, area.height);
  const width = Math.min(
    area.width,
    Math.max(minWidth, saved?.width ?? initialSize.width),
  );
  const height = Math.min(
    area.height,
    Math.max(minHeight, saved?.height ?? initialSize.height),
  );
  return {
    width,
    height,
    minWidth,
    minHeight,
    x: Math.max(area.x, Math.min(origin.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(origin.y, area.y + area.height - height)),
  };
}

/** The renderer-created child shares its opener's sandbox and needs no preload. */
export function toolWindowOptions(
  control: Rectangle,
  {title, mode, backgroundColor, ...placement}: ToolWindowOptions,
  page: 'app' | 'child',
): BrowserWindowConstructorOptions {
  const {webPreferences, ...testOptions} = windowTestOptions(mode);
  return {
    ...toolWindowBounds(control, placement),
    frame: false,
    show: false,
    title,
    icon: appIconPath,
    backgroundColor: backgroundColor ?? '#0e0e0e',
    ...testOptions,
    webPreferences: {
      ...(page === 'app' ? APP_PAGE : SANDBOXED_PAGE),
      ...webPreferences,
      backgroundThrottling: false,
    },
  };
}

/** Creates a hidden, independent app window and remembers its normal bounds. */
export function createToolWindow(
  control: Rectangle,
  options: ToolWindowOptions,
) {
  const win = new BrowserWindow(toolWindowOptions(control, options, 'app'));
  return configureToolWindow(win, control, options);
}

export function configureToolWindow(
  win: BrowserWindow,
  control: Rectangle,
  {mode, remember, ...placement}: ToolWindowOptions,
) {
  win.removeMenu();
  blockNavigation(win);
  discardTestFrames(win.webContents, mode);
  let alwaysOnTop = placement.saved?.alwaysOnTop;
  let appliedPin = false;
  const applyPin = (bounds?: Rectangle): void => {
    if (mode !== 'normal') return;
    const windows = process.platform === 'win32';
    const pin =
      alwaysOnTop === true &&
      (!windows ||
        (!overlapsPinnedOutput(win.getBounds()) &&
          (bounds === undefined || !overlapsPinnedOutput(bounds))));
    if (pin === appliedPin) return;
    // NOTE(0913vision): Windows shares one topmost band. Avoid Electron's
    // taskbar restack there and yield the band while overlapping a pinned output.
    if (pin) win.setAlwaysOnTop(true, windows ? 'pop-up-menu' : 'floating');
    else win.setAlwaysOnTop(false);
    appliedPin = pin;
  };
  const rememberPlacement = (): void =>
    remember({
      ...win.getNormalBounds(),
      ...(alwaysOnTop === undefined ? {} : {alwaysOnTop}),
    });
  const contents = win.webContents;
  const pin: ToolWindowPin = {
    get: () => alwaysOnTop ?? false,
    set: value => {
      if (value === (alwaysOnTop ?? false)) return;
      alwaysOnTop = value;
      applyPin();
      rememberPlacement();
    },
  };
  pins.set(contents, pin);
  if (alwaysOnTop === true) applyPin();
  if (mode === 'normal' && process.platform === 'win32') {
    const refreshPin = (): void => applyPin();
    const stopWatching = watchPinnedOutputBounds(refreshPin);
    win.once('closed', stopWatching);
    win.on('will-move', (_event, bounds) => applyPin(bounds));
    win.on('will-resize', (_event, bounds) => applyPin(bounds));
    win.on('move', refreshPin);
    win.on('resize', refreshPin);
  }
  win.once('closed', () => pins.delete(contents));
  win.on('moved', rememberPlacement);
  win.on('resized', rememberPlacement);
  win.on('close', rememberPlacement);
  const placeAt = (
    anchor: NonNullable<ToolWindowPlacement['anchor']>,
  ): void => {
    const {x, y, width, height} = toolWindowBounds(control, {
      ...placement,
      anchor,
    });
    win.setBounds({x, y, width, height});
  };
  return {win, rememberPlacement, placeAt, pin};
}

/** Starts loading after the caller has installed the window's event handlers. */
export function loadToolWindow(
  win: BrowserWindow,
  page: PageRequest,
  {log, description}: {readonly log: Logger; readonly description: string},
): void {
  startLoading(win, page).catch((error: unknown) => {
    if (win.isDestroyed()) return;
    log.error(`Could not load the ${description} window`, error);
    win.destroy();
  });
}
