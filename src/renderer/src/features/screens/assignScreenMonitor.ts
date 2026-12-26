import type {MonitorInfo} from '@core/schema/screens/monitors';
import type {Screen} from '@core/schema/screens/screens';
import {sameMonitorIdentity, monitorSerialKey} from '@core/screens';

/** The screens and the monitor to give to one of them. */
export interface MonitorAssignmentInput {
  readonly screens: readonly Screen[];
  readonly screenId: string;
  readonly monitor: MonitorInfo;
  /** Saved assignments associated with the publication or queued edit. */
  readonly observedScreens?: readonly Screen[] | undefined;
}

function savedOnMonitor(screen: Screen, monitor: MonitorInfo): boolean {
  const saved = screen.display;
  if (saved?.identity === undefined) return saved?.id === monitor.id;
  const serial = monitorSerialKey(saved.identity);
  return serial !== undefined
    ? serial === monitorSerialKey(monitor.identity)
    : saved.identity.devicePath.toUpperCase() ===
        monitor.identity?.devicePath.toUpperCase();
}

function sameAssignment(before: Screen | undefined, current: Screen): boolean {
  if (before?.method !== current.method) return false;
  const saved = before.display;
  const next = current.display;
  if (saved === next) return true;
  if (saved === undefined || next === undefined) return false;
  return (
    sameMonitorIdentity(saved.identity, next.identity) &&
    saved.id === next.id &&
    saved.name === next.name &&
    saved.number === next.number &&
    saved.scaleFactor === next.scaleFactor &&
    saved.bounds.x === next.bounds.x &&
    saved.bounds.y === next.bounds.y &&
    saved.bounds.width === next.bounds.width &&
    saved.bounds.height === next.bounds.height
  );
}

/** Screens that would lose this monitor, including fallback matches from main. */
export function monitorUsers({
  screens,
  monitor,
  screenId,
  observedScreens = screens,
}: Omit<MonitorAssignmentInput, 'screenId'> & {
  readonly screenId?: string;
}): readonly Screen[] {
  if (monitor.hasMainWindow || monitor.id === undefined) return [];
  const observed = new Map(observedScreens.map(screen => [screen.id, screen]));
  return screens.filter(
    screen =>
      screen.id !== screenId &&
      (savedOnMonitor(screen, monitor) ||
        (monitor.screenIds.includes(screen.id) &&
          sameAssignment(observed.get(screen.id), screen))),
  );
}

export function monitorMeta(
  size: string,
  input: Parameters<typeof monitorUsers>[0],
): string {
  return [size, ...monitorUsers(input).map(screen => screen.name)].join('  ');
}

/** Assigns one monitor and releases its previous screen in the same document. */
export function assignScreenMonitor({
  screens,
  screenId,
  monitor,
  observedScreens = screens,
}: MonitorAssignmentInput): readonly Screen[] {
  if (
    screens.some(screen => screen.id === screenId && screen.method === 'ndi') ||
    monitor.hasMainWindow ||
    monitor.id === undefined ||
    !screens.some(screen => screen.id === screenId)
  ) {
    return screens;
  }
  const display = {
    ...(monitor.identity === undefined ? {} : {identity: monitor.identity}),
    id: monitor.id,
    name: monitor.name,
    number: monitor.number,
    bounds: monitor.bounds,
    scaleFactor: monitor.scaleFactor,
  };
  const users = monitorUsers({screens, screenId, monitor, observedScreens});
  return screens.map(screen => {
    if (screen.id === screenId) {
      return {...screen, method: 'fullscreen', display};
    }
    if (!users.includes(screen)) return screen;
    const unassigned = {...screen};
    delete unassigned.display;
    return unassigned;
  });
}
