import {BrowserWindow, screen} from 'electron';
import type {PushEndpoint} from '@contracts/ipc/endpoint';
import {slideNotesEndpoints} from '@contracts/ipc/slideNotes';
import {
  EMPTY_SLIDE_NOTES,
  type NotesDrag,
  type NotesPoint,
  type NotesZone,
} from '@core/schema/app/slideNotes';
import {inNotesZone, pastNotesZone} from '@core/app';
import {NotesWindowDrag} from './slideNotesDrag';
import {IpcHost, pushToWindow, type Caller} from '../base/ipcHost';
import type {Logger} from '../base/log';
import {appIconPath} from '../base/renderers/appIcon';
import {blockNavigation, startLoading} from '../base/renderers/page';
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
const RELEASE_INSET = 16;
const DOCK_PREVIEW_OPACITY = 0.65;
const DOCK_HANDOFF_MS = 500;
const OPEN_HANDOFF_MS = 5000;
const PAGE = {name: 'index', query: {window: 'notes'}} as const;

interface NotesWindowOptions {
  readonly config: Pick<AppConfigFile, 'notesWindow' | 'setNotesWindow'>;
  readonly mode: WindowMode;
  readonly log: Logger;
  readonly isControlWindow: (win: BrowserWindow) => boolean;
}

interface TearOffDrag {
  readonly offset: NotesPoint;
  started: boolean;
}

function windowBounds(
  control: BrowserWindow,
  saved: NotesWindowOptions['config']['notesWindow'],
  release: NotesPoint | undefined,
) {
  const controlBounds = control.getBounds();
  const area = (
    release === undefined
      ? screen.getDisplayMatching(saved ?? controlBounds)
      : screen.getDisplayNearestPoint(release)
  ).workArea;
  const anchor =
    release === undefined
      ? {
          x: saved?.x ?? controlBounds.x + controlBounds.width,
          y: saved?.y ?? controlBounds.y,
        }
      : {x: release.x - RELEASE_INSET, y: release.y - RELEASE_INSET};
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
    x: Math.max(area.x, Math.min(anchor.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(anchor.y, area.y + area.height - height)),
  };
}

function createNotesWindow(
  control: BrowserWindow,
  {config, mode, log}: NotesWindowOptions,
  placement: {
    readonly release: NotesPoint | undefined;
    readonly canRemember: () => boolean;
  },
): BrowserWindow {
  const {webPreferences, ...testOptions} = windowTestOptions(mode);
  const win = new BrowserWindow({
    ...windowBounds(control, config.notesWindow, placement.release),
    frame: false,
    show: false,
    title: '슬라이드 노트',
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
  const remember = (): void => {
    if (placement.canRemember()) rememberNotesWindow(config, win);
  };
  win.on('moved', remember);
  win.on('resized', remember);
  win.on('close', remember);
  startLoading(win, PAGE).catch((error: unknown) => {
    if (win.isDestroyed()) return;
    log.error('Could not load the slide notes window', error);
    win.destroy();
  });
  return win;
}

function rememberNotesWindow(
  config: NotesWindowOptions['config'],
  win: BrowserWindow,
): void {
  config.setNotesWindow({...win.getNormalBounds(), maximized: false});
}

function screenZone(
  control: BrowserWindow,
  zone: NotesZone | null,
): NotesZone | null {
  if (zone === null || control.isDestroyed() || control.isMinimized()) {
    return null;
  }
  const bounds = control.getContentBounds();
  const zoom = control.webContents.getZoomFactor();
  return {
    x: bounds.x + zone.x * zoom,
    y: bounds.y + zone.y * zoom,
    width: zone.width * zoom,
    height: zone.height * zoom,
  };
}

/** Opens one independent notes window and supplies its latest operator cue. */
export function registerSlideNotes(options: NotesWindowOptions): () => void {
  const {log, mode, isControlWindow} = options;
  const ipc = new IpcHost(log);
  let win: BrowserWindow | null = null;
  let owner: BrowserWindow | null = null;
  let snapshot = EMPTY_SLIDE_NOTES;
  let zone: NotesZone | null = null;
  let detached = false;
  let painted = false;
  let tearOff: TearOffDrag | null = null;
  let savePlacement = false;
  let dockTimer: ReturnType<typeof setTimeout> | undefined;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  const position = (point: NotesPoint): NotesPoint =>
    mode === 'normal' ? screen.getCursorScreenPoint() : point;
  const toOwner = <T>(endpoint: PushEndpoint<T>, value: T): void => {
    if (owner !== null && !owner.isDestroyed()) {
      pushToWindow(owner.webContents, endpoint, {value, log});
    }
  };
  const setDetached = (value: boolean): void => {
    if (detached === value) return;
    detached = value;
    toOwner(slideNotesEndpoints.detachedChanged, value);
  };
  const controlFor = ({
    isMainFrame,
    contents,
  }: Caller): BrowserWindow | null => {
    const caller = isMainFrame ? BrowserWindow.fromWebContents(contents) : null;
    return caller !== null && isControlWindow(caller) ? caller : null;
  };
  const fromNotes = ({contents, isMainFrame}: Caller): boolean =>
    isMainFrame && win?.webContents === contents;
  const finishDock = (): void => {
    if (dockTimer === undefined) return;
    clearTimeout(dockTimer);
    dockTimer = undefined;
    win?.close();
  };
  const beginDock = (): void => {
    if (!detached) return;
    setDetached(false);
    dockTimer = setTimeout(finishDock, DOCK_HANDOFF_MS);
  };
  const drag = new NotesWindowDrag({
    over: point =>
      owner !== null && inNotesZone(screenZone(owner, zone), point),
    highlight: value => {
      toOwner(slideNotesEndpoints.dockHover, value);
      if (mode === 'normal' && dockTimer === undefined) {
        win?.setOpacity(value ? DOCK_PREVIEW_OPACITY : 1);
      }
    },
    dock: beginDock,
  });
  const reveal = (): void => {
    if (win === null || detached || !painted || tearOff?.started === false) {
      return;
    }
    if (mode === 'normal') win.showInactive();
    setDetached(true);
  };
  const open = (control: BrowserWindow, release?: NotesPoint): void => {
    if (win !== null) {
      if (detached && mode === 'normal') {
        if (win.isMinimized()) win.restore();
        if (win.isVisible()) win.focus();
      }
      return;
    }
    savePlacement = tearOff === null;
    const created = createNotesWindow(control, options, {
      release,
      canRemember: () => savePlacement,
    });
    win = created;
    owner = control;
    openTimer = setTimeout(() => {
      log.warn('The slide notes window did not finish painting');
      created.close();
    }, OPEN_HANDOFF_MS);
    const closeWithControl = (): void => {
      snapshot = EMPTY_SLIDE_NOTES;
      zone = null;
      created.close();
    };
    control.once('closed', closeWithControl);
    created.once('closed', () => {
      clearTimeout(openTimer);
      openTimer = undefined;
      control.removeListener('closed', closeWithControl);
      clearTimeout(dockTimer);
      dockTimer = undefined;
      win = null;
      painted = false;
      tearOff = null;
      drag.clear();
      setDetached(false);
      owner = null;
    });
  };
  const beginTearOff = (control: BrowserWindow, offset: NotesPoint): void => {
    if (win !== null || screenZone(control, zone) === null) return;
    const zoom = control.webContents.getZoomFactor();
    tearOff = {
      offset: {x: Math.round(offset.x * zoom), y: Math.round(offset.y * zoom)},
      started: false,
    };
    open(control);
  };
  const updateTearOff = (
    control: BrowserWindow,
    {phase, point}: NotesDrag,
  ): void => {
    const active = tearOff;
    if (active === null || win === null || phase === 'start') return;
    if (phase === 'cancel') {
      tearOff = null;
      if (detached) beginDock();
      else win.destroy();
      return;
    }
    const cursor = position(point);
    const dockZone = screenZone(control, zone);
    active.started ||= dockZone !== null && pastNotesZone(dockZone, cursor);
    if (active.started) {
      win.setPosition(cursor.x - active.offset.x, cursor.y - active.offset.y);
      reveal();
    }
    if (phase !== 'drop') return;
    tearOff = null;
    if (active.started) {
      savePlacement = true;
      rememberNotesWindow(options.config, win);
    } else {
      win.destroy();
    }
  };
  ipc.signal(slideNotesEndpoints.open, caller => {
    const control = controlFor(caller);
    if (control !== null) open(control);
  });
  ipc.message(slideNotesEndpoints.tearOff, (point, caller) => {
    const control = controlFor(caller);
    if (control !== null) open(control, position(point));
  });
  ipc.message(slideNotesEndpoints.beginTearOff, (offset, caller) => {
    const control = controlFor(caller);
    if (control !== null) beginTearOff(control, offset);
  });
  ipc.signal(slideNotesEndpoints.ready, caller => {
    if (!fromNotes(caller) || painted) return;
    clearTimeout(openTimer);
    openTimer = undefined;
    painted = true;
    reveal();
  });
  ipc.signal(slideNotesEndpoints.dock, caller => {
    if (fromNotes(caller) && tearOff === null) drag.dock();
  });
  ipc.signal(slideNotesEndpoints.dockedReady, caller => {
    if (owner !== null && controlFor(caller) === owner) finishDock();
  });
  ipc.message(slideNotesEndpoints.dockZone, (value, caller) => {
    if (controlFor(caller) === null) return;
    zone = value;
    if (zone === null) drag.clearHighlight();
  });
  ipc.message(slideNotesEndpoints.drag, (value, caller) => {
    const control = controlFor(caller);
    if (control !== null && control === owner) {
      updateTearOff(control, value);
    } else if (
      fromNotes(caller) &&
      win !== null &&
      detached &&
      tearOff === null
    ) {
      drag.handle(win, {...value, point: position(value.point)});
    }
  });
  ipc.query(
    slideNotesEndpoints.detached,
    caller => controlFor(caller) !== null && detached,
  );
  ipc.query(slideNotesEndpoints.get, ({contents, isMainFrame}) =>
    isMainFrame && win?.webContents === contents ? snapshot : EMPTY_SLIDE_NOTES,
  );
  ipc.message(slideNotesEndpoints.set, (value, caller) => {
    if (
      controlFor(caller) === null ||
      (value.current === snapshot.current && value.next === snapshot.next)
    ) {
      return;
    }
    snapshot = value;
    if (win !== null) {
      pushToWindow(win.webContents, slideNotesEndpoints.changed, {value, log});
    }
  });
  return () => {
    ipc.close();
    clearTimeout(openTimer);
    clearTimeout(dockTimer);
    dockTimer = undefined;
    win?.close();
  };
}
