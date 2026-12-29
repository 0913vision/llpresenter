import {
  BrowserWindow,
  screen,
  type HandlerDetails,
  type WindowOpenHandlerResponse,
} from 'electron';
import type {PushEndpoint} from '@contracts/ipc/endpoint';
import {NOTES_CHILD_NAME, slideNotesEndpoints} from '@contracts/ipc/slideNotes';
import {type NotesPoint, type NotesZone} from '@core/schema/app/slideNotes';
import {inNotesZone} from '@core/app';
import {NotesWindowDrag} from './slideNotesDrag';
import {IpcHost, pushToWindow, type Caller} from '../base/ipcHost';
import type {Logger} from '../base/log';
import {
  configureToolWindow,
  toolWindowOptions,
  type ToolWindowOptions,
} from '../base/renderers/toolWindow';
import type {WindowMode} from '../base/renderers/windowMode';
import type {UiZoomRegistration} from '../store/settings/uiZoom';
import type {AppConfigFile} from '../store/locations/appConfigFile';

const DEFAULT_WIDTH = 480;
const DEFAULT_HEIGHT = 360;
const MIN_WIDTH = 280;
const MIN_HEIGHT = 180;
const DOCK_PREVIEW_OPACITY = 0.65;
const DOCK_HANDOFF_MS = 500;
const OPEN_HANDOFF_MS = 5000;

interface NotesWindowOptions {
  readonly zoom: Pick<UiZoomRegistration, 'attachTool'>;
  readonly config: Pick<AppConfigFile, 'notesWindow' | 'setNotesWindow'>;
  readonly mode: WindowMode;
  readonly log: Logger;
  readonly isControlWindow: (win: BrowserWindow) => boolean;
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

/** Only the control's named, same-origin blank child may open. */
export function registerSlideNotes(options: NotesWindowOptions): () => void {
  const {log, mode, isControlWindow} = options;
  const ipc = new IpcHost(log);
  let owner: BrowserWindow | null = null;
  let tool: ReturnType<typeof configureToolWindow> | null = null;
  let zone: NotesZone | null = null;
  let offset: NotesPoint | null = null;
  let shown = false;
  let positioned = false;
  let painted = false;
  let savePlacement = false;
  let threshold = 0;
  let dockTimer: ReturnType<typeof setTimeout> | undefined;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  const toOwner = <T>(endpoint: PushEndpoint<T>, value: T): void => {
    if (owner !== null && !owner.isDestroyed()) {
      pushToWindow(owner.webContents, endpoint, {value, log});
    }
  };
  const over = (point: NotesPoint): boolean =>
    owner !== null && inNotesZone(screenZone(owner, zone), point);
  const finishDock = (): void => {
    if (dockTimer === undefined) return;
    clearTimeout(dockTimer);
    dockTimer = undefined;
    tool?.win.close();
  };
  const beginDock = (): void => {
    if (tool === null || dockTimer !== undefined) return;
    offset = null;
    toOwner(slideNotesEndpoints.redock, true);
    if (!shown) {
      tool.win.close();
      return;
    }
    dockTimer = setTimeout(finishDock, DOCK_HANDOFF_MS);
  };
  const drag = new NotesWindowDrag({
    over,
    highlight: value => {
      toOwner(slideNotesEndpoints.dockHover, value);
      if (mode === 'normal' && dockTimer === undefined) {
        tool?.win.setOpacity(value ? DOCK_PREVIEW_OPACITY : 1);
      }
    },
    dock: beginDock,
  });
  const reveal = (): void => {
    if (tool === null || !painted || !positioned || shown) return;
    clearTimeout(openTimer);
    shown = true;
    if (mode === 'normal') {
      tool.win.showInactive();
      tool.win.moveTop();
    }
    const time = Date.now();
    log.debug?.('Slide notes shown', {time, elapsedMs: time - threshold});
  };
  const placement = (): ToolWindowOptions => ({
    title: '슬라이드 노트',
    mode,
    backgroundColor: '#1c1c1c',
    saved: options.config.notesWindow,
    initialSize: {width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT},
    minimumSize: {width: MIN_WIDTH, height: MIN_HEIGHT},
    remember: bounds => {
      if (savePlacement) {
        options.config.setNotesWindow({...bounds, maximized: false});
      }
    },
  });
  const created = (win: BrowserWindow): void => {
    if (owner === null || tool !== null) {
      win.destroy();
      return;
    }
    tool = configureToolWindow(win, owner.getBounds(), placement());
    options.zoom.attachTool(win.webContents);
    toOwner(slideNotesEndpoints.pinChanged, tool.pin.get());
    openTimer = setTimeout(() => {
      log.warn('The slide notes window did not finish painting');
      win.close();
    }, OPEN_HANDOFF_MS);
    win.once('closed', () => {
      clearTimeout(openTimer);
      clearTimeout(dockTimer);
      dockTimer = undefined;
      tool = null;
      offset = null;
      shown = false;
      positioned = false;
      painted = false;
      savePlacement = false;
      drag.clear();
      toOwner(slideNotesEndpoints.redock, true);
    });
  };
  const allowChild = ({
    url,
    frameName,
    features,
    postBody,
  }: HandlerDetails): WindowOpenHandlerResponse => {
    if (
      owner === null ||
      !isControlWindow(owner) ||
      tool !== null ||
      url !== 'about:blank' ||
      frameName !== NOTES_CHILD_NAME ||
      features !== '' ||
      postBody !== undefined
    ) {
      return {action: 'deny'};
    }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: toolWindowOptions(
        owner.getBounds(),
        placement(),
        'child',
      ),
    };
  };
  const detachOwner = (): void => {
    const control = owner;
    owner = null;
    zone = null;
    tool?.win.destroy();
    if (control !== null && !control.isDestroyed()) {
      control.webContents.removeListener('did-create-window', created);
      control.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
      control.removeListener('closed', detachOwner);
    }
  };
  const controlFor = ({
    isMainFrame,
    contents,
  }: Caller): BrowserWindow | null => {
    const control = isMainFrame
      ? BrowserWindow.fromWebContents(contents)
      : null;
    return control !== null && isControlWindow(control) ? control : null;
  };
  ipc.message(slideNotesEndpoints.dockZone, (value, caller) => {
    const control = controlFor(caller);
    if (control === null) return;
    if (control !== owner) {
      detachOwner();
      owner = control;
      control.webContents.setWindowOpenHandler(allowChild);
      control.webContents.on('did-create-window', created);
      control.once('closed', detachOwner);
    }
    zone = value;
    if (zone === null) drag.clearHighlight();
  });
  ipc.message(
    slideNotesEndpoints.beginTearOff,
    ({offset: grab, threshold: started}, caller) => {
      const control = controlFor(caller);
      if (control === null || control !== owner || tool === null || shown) {
        return;
      }
      threshold = started;
      log.debug?.('Slide notes drag threshold', {time: threshold});
      const zoom = control.webContents.getZoomFactor();
      offset = {x: Math.round(grab.x * zoom), y: Math.round(grab.y * zoom)};
    },
  );
  ipc.signal(slideNotesEndpoints.ready, caller => {
    if (owner === null || controlFor(caller) !== owner || tool === null) return;
    painted = true;
    reveal();
  });
  ipc.signal(slideNotesEndpoints.dock, caller => {
    if (owner !== null && controlFor(caller) === owner) drag.dock();
  });
  ipc.signal(slideNotesEndpoints.dockedReady, caller => {
    if (owner !== null && controlFor(caller) === owner) finishDock();
  });
  ipc.message(slideNotesEndpoints.pin, (value, caller) => {
    if (owner === null || controlFor(caller) !== owner || tool === null) return;
    tool.pin.set(value);
    toOwner(slideNotesEndpoints.pinChanged, tool.pin.get());
  });
  ipc.message(slideNotesEndpoints.drag, (value, caller) => {
    if (
      owner === null ||
      controlFor(caller) !== owner ||
      tool === null ||
      dockTimer !== undefined
    ) {
      return;
    }
    const point =
      mode === 'normal' ? screen.getCursorScreenPoint() : value.point;
    if (offset === null) {
      if (shown) drag.handle(tool.win, {...value, point});
      return;
    }
    if (value.phase === 'cancel' || (value.phase === 'drop' && over(point))) {
      drag.dock();
      return;
    }
    const origin = {x: point.x - offset.x, y: point.y - offset.y};
    if (!positioned) {
      tool.placeAt({displayPoint: point, origin});
      positioned = true;
    }
    tool.win.setPosition(origin.x, origin.y);
    if (value.phase === 'drop') {
      offset = null;
      drag.clearHighlight();
      savePlacement = true;
      tool.rememberPlacement();
    } else {
      drag.updateHighlight(point);
    }
    reveal();
  });
  return () => {
    ipc.close();
    detachOwner();
  };
}
