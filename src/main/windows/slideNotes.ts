import {BrowserWindow, screen} from 'electron';
import type {PushEndpoint} from '@contracts/ipc/endpoint';
import {slideNotesEndpoints} from '@contracts/ipc/slideNotes';
import {
  EMPTY_SLIDE_NOTES,
  type NotesDrag,
  type NotesPoint,
  type NotesZone,
} from '@core/schema/app/slideNotes';
import {inNotesZone, isNotesDrag} from '@core/app';
import {NotesWindowDrag} from './slideNotesDrag';
import {IpcHost, pushToWindow, type Caller} from '../base/ipcHost';
import type {Logger} from '../base/log';
import {createToolWindow, loadToolWindow} from '../base/renderers/toolWindow';
import type {WindowMode} from '../base/renderers/windowMode';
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
  readonly idle: Promise<boolean>;
  readonly config: Pick<AppConfigFile, 'notesWindow' | 'setNotesWindow'>;
  readonly mode: WindowMode;
  readonly log: Logger;
  readonly isControlWindow: (win: BrowserWindow) => boolean;
}

interface TearOffDrag {
  readonly offset: NotesPoint;
  start?: NotesPoint;
  cursor?: NotesPoint;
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
  let requested = false;
  let idle = false;
  let stopped = false;
  let warmTimer: ReturnType<typeof setTimeout> | undefined;
  let placeAt: ReturnType<typeof createToolWindow>['placeAt'] | undefined;
  let tearOff: TearOffDrag | null = null;
  let savePlacement = false;
  let rememberPlacement: (() => void) | undefined;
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
    if (win === null || detached || !painted || !requested) {
      return;
    }
    if (tearOff?.cursor !== undefined) {
      const cursor = position(tearOff.cursor);
      win.setPosition(cursor.x - tearOff.offset.x, cursor.y - tearOff.offset.y);
      drag.updateHighlight(cursor);
    }
    if (mode === 'normal') {
      win.setSkipTaskbar(false);
      win.showInactive();
    }
    requested = false;
    setDetached(true);
  };
  const scheduleWarmup = (control: BrowserWindow): void => {
    if (!idle || stopped || win !== null || warmTimer !== undefined) return;
    warmTimer = setTimeout(() => {
      warmTimer = undefined;
      if (
        !stopped &&
        win === null &&
        !control.isDestroyed() &&
        isControlWindow(control)
      ) {
        prepare(control);
      }
    }, 0);
  };
  const prepare = (control: BrowserWindow): void => {
    if (win !== null) return;
    clearTimeout(warmTimer);
    warmTimer = undefined;
    savePlacement = false;
    const {
      win: created,
      rememberPlacement: remember,
      placeAt: place,
    } = createToolWindow(control.getBounds(), {
      title: '슬라이드 노트',
      mode,
      saved: options.config.notesWindow,
      initialSize: {width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT},
      minimumSize: {width: MIN_WIDTH, height: MIN_HEIGHT},
      remember: bounds => {
        if (savePlacement) {
          options.config.setNotesWindow({...bounds, maximized: false});
        }
      },
    });
    if (mode === 'normal') created.setSkipTaskbar(true);
    win = created;
    placeAt = place;
    rememberPlacement = remember;
    owner = control;
    openTimer = setTimeout(() => {
      log.warn('The slide notes window did not finish painting');
      created.close();
    }, OPEN_HANDOFF_MS);
    const closeWithControl = (): void => {
      snapshot = EMPTY_SLIDE_NOTES;
      zone = null;
      created.destroy();
    };
    control.once('closed', closeWithControl);
    created.once('closed', () => {
      clearTimeout(openTimer);
      openTimer = undefined;
      control.removeListener('closed', closeWithControl);
      clearTimeout(dockTimer);
      dockTimer = undefined;
      win = null;
      const replenish = painted;
      requested = false;
      placeAt = undefined;
      rememberPlacement = undefined;
      painted = false;
      tearOff = null;
      drag.clear();
      if (detached) setDetached(false);
      else toOwner(slideNotesEndpoints.detachedChanged, false);
      owner = null;
      if (replenish) scheduleWarmup(control);
    });
    loadToolWindow(created, PAGE, {log, description: 'slide notes'});
  };
  const open = (control: BrowserWindow, release?: NotesPoint): void => {
    if (detached && win !== null && mode === 'normal') {
      if (win.isMinimized()) win.restore();
      if (win.isVisible()) win.focus();
      return;
    }
    if (requested || detached || tearOff !== null || dockTimer !== undefined) {
      return;
    }
    prepare(control);
    if (release !== undefined) {
      placeAt?.({
        displayPoint: release,
        origin: {x: release.x - RELEASE_INSET, y: release.y - RELEASE_INSET},
      });
    }
    savePlacement = true;
    requested = true;
    reveal();
  };
  const beginTearOff = (control: BrowserWindow, offset: NotesPoint): void => {
    if (
      requested ||
      detached ||
      tearOff !== null ||
      dockTimer !== undefined ||
      screenZone(control, zone) === null
    ) {
      return;
    }
    const zoom = control.webContents.getZoomFactor();
    tearOff = {
      offset: {x: Math.round(offset.x * zoom), y: Math.round(offset.y * zoom)},
    };
    prepare(control);
  };
  const cancelTearOff = (): void => {
    tearOff = null;
    requested = false;
    if (detached) drag.dock();
    else toOwner(slideNotesEndpoints.detachedChanged, false);
  };
  const updateTearOff = (
    control: BrowserWindow,
    {phase, point}: NotesDrag,
  ): void => {
    const active = tearOff;
    if (active === null || win === null) {
      if (phase === 'move' && !detached) {
        toOwner(slideNotesEndpoints.detachedChanged, false);
      }
      return;
    }
    if (phase === 'start') {
      active.start = point;
      return;
    }
    if (phase === 'cancel' || active.start === undefined) {
      cancelTearOff();
      return;
    }
    if (active.cursor === undefined && !isNotesDrag(active.start, point)) {
      if (phase === 'drop') tearOff = null;
      return;
    }
    const cursor = position(point);
    active.cursor = cursor;
    if (!detached) requested = true;
    if (phase === 'drop' && inNotesZone(screenZone(control, zone), cursor)) {
      cancelTearOff();
      return;
    }
    if (detached || phase === 'drop') {
      win.setPosition(cursor.x - active.offset.x, cursor.y - active.offset.y);
    }
    if (phase === 'drop') {
      tearOff = null;
      drag.clearHighlight();
      savePlacement = true;
      rememberPlacement?.();
    } else if (detached) {
      drag.updateHighlight(cursor);
    }
    reveal();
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
    const control = controlFor(caller);
    if (control === null) return;
    scheduleWarmup(control);
    zone = value;
    if (zone === null) drag.clearHighlight();
  });
  ipc.message(slideNotesEndpoints.drag, (value, caller) => {
    const control = controlFor(caller);
    if (control !== null && control === owner) {
      updateTearOff(control, value);
    } else if (control !== null && value.phase === 'move') {
      pushToWindow(control.webContents, slideNotesEndpoints.detachedChanged, {
        value: false,
        log,
      });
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
  options.idle
    .then(ready => {
      if (!ready || stopped) return;
      idle = true;
      const control = BrowserWindow.getAllWindows().find(isControlWindow);
      if (control !== undefined) scheduleWarmup(control);
    })
    .catch((error: unknown) =>
      log.error('Could not prepare slide notes', error),
    );
  return () => {
    stopped = true;
    clearTimeout(warmTimer);
    ipc.close();
    clearTimeout(openTimer);
    clearTimeout(dockTimer);
    dockTimer = undefined;
    win?.destroy();
  };
}
