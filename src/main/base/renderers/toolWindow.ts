import {
  BrowserWindow,
  screen,
  type Point,
  type Rectangle,
  type Size,
} from 'electron';
import type {Logger} from '../log';
import {blockNavigation, startLoading, type PageRequest} from './page';
import {APP_PAGE} from './pagePreferences';
import {appIconPath} from './appIcon';
import {
  discardTestFrames,
  windowTestOptions,
  type WindowMode,
} from './windowMode';

interface ToolWindowPlacement {
  readonly saved?: Rectangle | undefined;
  readonly initialSize: Size;
  readonly minimumSize: Size;
  readonly anchor?:
    {readonly displayPoint: Point; readonly origin: Point} | undefined;
  readonly fallbackWhenOffscreen?: boolean;
}

interface ToolWindowOptions extends ToolWindowPlacement {
  readonly title: string;
  readonly mode: WindowMode;
  readonly remember: (bounds: Rectangle) => void;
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

/** Creates a hidden, independent app window and remembers its normal bounds. */
export function createToolWindow(
  control: Rectangle,
  {title, mode, remember, ...placement}: ToolWindowOptions,
) {
  const {webPreferences, ...testOptions} = windowTestOptions(mode);
  const win = new BrowserWindow({
    ...toolWindowBounds(control, placement),
    frame: false,
    show: false,
    title,
    icon: appIconPath,
    backgroundColor: '#0e0e0e',
    ...testOptions,
    webPreferences: {
      ...APP_PAGE,
      ...webPreferences,
      backgroundThrottling: false,
    },
  });
  win.removeMenu();
  blockNavigation(win);
  discardTestFrames(win.webContents, mode);
  const rememberPlacement = (): void => remember(win.getNormalBounds());
  win.on('moved', rememberPlacement);
  win.on('resized', rememberPlacement);
  win.on('close', rememberPlacement);
  return {win, rememberPlacement};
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
