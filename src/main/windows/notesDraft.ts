import {BrowserWindow, screen} from 'electron';
import {notesDraftEndpoints} from '@contracts/ipc/notesDraft';
import type {NotesSnapshot} from '@core/schema/app/notesDraft';
import {IpcHost, pushToWindow, type Caller} from '../base/ipcHost';
import type {Logger} from '../base/log';
import {appIconPath} from '../base/renderers/appIcon';
import {blockNavigation, loadPage} from '../base/renderers/page';
import {APP_PAGE} from '../base/renderers/pagePreferences';
import {
  discardTestFrames,
  windowTestOptions,
  type WindowMode,
} from '../base/renderers/windowMode';
import type {AppConfigFile} from '../store/locations/appConfigFile';

const DEFAULT_WIDTH = 480;
const DEFAULT_HEIGHT = 360;
const MIN_WIDTH = 280;
const MIN_HEIGHT = 180;
const PAGE = {name: 'index', query: {window: 'notes'}} as const;
const EMPTY_NOTE: NotesSnapshot = {current: null};

interface NotesWindowOptions {
  readonly config: Pick<AppConfigFile, 'notesWindow' | 'setNotesWindow'>;
  readonly mode: WindowMode;
  readonly log: Logger;
  readonly isControlWindow: (win: BrowserWindow) => boolean;
}

function windowBounds(
  control: BrowserWindow,
  saved: NotesWindowOptions['config']['notesWindow'],
) {
  const controlBounds = control.getBounds();
  const area = screen.getDisplayMatching(saved ?? controlBounds).workArea;
  const minWidth = Math.min(MIN_WIDTH, area.width);
  const minHeight = Math.min(MIN_HEIGHT, area.height);
  const width = Math.min(
    area.width,
    Math.max(minWidth, saved?.width ?? DEFAULT_WIDTH),
  );
  const height = Math.min(
    area.height,
    Math.max(minHeight, saved?.height ?? DEFAULT_HEIGHT),
  );
  return {
    width,
    height,
    minWidth,
    minHeight,
    x: Math.max(
      area.x,
      Math.min(
        saved?.x ?? controlBounds.x + controlBounds.width,
        area.x + area.width - width,
      ),
    ),
    y: Math.max(
      area.y,
      Math.min(saved?.y ?? controlBounds.y, area.y + area.height - height),
    ),
  };
}

function createNotesWindow(
  control: BrowserWindow,
  {config, mode, log}: NotesWindowOptions,
): BrowserWindow {
  const {webPreferences, ...testOptions} = windowTestOptions(mode);
  const win = new BrowserWindow({
    ...windowBounds(control, config.notesWindow),
    show: false,
    title: '슬라이드 노트',
    icon: appIconPath,
    backgroundColor: '#0e0e0e',
    ...testOptions,
    webPreferences: {...APP_PAGE, ...webPreferences},
  });
  win.removeMenu();
  blockNavigation(win);
  discardTestFrames(win.webContents, mode);
  if (mode === 'normal') {
    const remember = (): void => {
      config.setNotesWindow({...win.getNormalBounds(), maximized: false});
    };
    win.on('moved', remember);
    win.on('resized', remember);
    win.on('close', remember);
    win.once('ready-to-show', () => win.showInactive());
  }
  loadPage(win, PAGE, log);
  return win;
}

/** Opens one independent notes window and supplies its latest operator cue. */
export function registerNotesDraft(options: NotesWindowOptions): () => void {
  const {log, mode, isControlWindow} = options;
  const ipc = new IpcHost(log);
  let win: BrowserWindow | null = null;
  let snapshot = EMPTY_NOTE;
  const controlFor = ({
    isMainFrame,
    contents,
  }: Caller): BrowserWindow | null => {
    const caller = isMainFrame ? BrowserWindow.fromWebContents(contents) : null;
    return caller !== null && isControlWindow(caller) ? caller : null;
  };
  ipc.signal(notesDraftEndpoints.open, caller => {
    const control = controlFor(caller);
    if (control === null) return;
    if (win !== null) {
      if (mode === 'normal') {
        if (win.isMinimized()) win.restore();
        if (win.isVisible()) win.focus();
      }
      return;
    }
    const created = createNotesWindow(control, options);
    win = created;
    const closeWithControl = (): void => created.destroy();
    control.once('closed', closeWithControl);
    created.once('closed', () => {
      control.removeListener('closed', closeWithControl);
      win = null;
    });
  });
  ipc.query(notesDraftEndpoints.get, ({contents, isMainFrame}) =>
    isMainFrame && win?.webContents === contents ? snapshot : EMPTY_NOTE,
  );
  ipc.message(notesDraftEndpoints.set, (value, caller) => {
    if (controlFor(caller) === null || value.current === snapshot.current) {
      return;
    }
    snapshot = value;
    if (win !== null) {
      pushToWindow(win.webContents, notesDraftEndpoints.changed, {value, log});
    }
  });
  return () => {
    ipc.close();
    win?.close();
  };
}
