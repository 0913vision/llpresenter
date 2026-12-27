import type {MonitorInfo, MonitorList} from '@core/schema/screens/monitors';
import {inScreenOrder, type Screen} from '@core/schema/screens/screens';
import {monitorPixelSize, pixelSizeText, targetSize} from '../displaySizes';
import {monitorAssignment, targetByMethod} from '@core/screens';

/** A monitor's box in the display layout, placed in percent of the whole. */
export interface MonitorBox {
  readonly number: number;
  readonly name: string;
  readonly resolution: string;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** The names of the screens that show full screen on this monitor. */
  readonly screens: readonly string[];
  readonly screenIds: readonly string[];
  readonly control: boolean;
  readonly selected: boolean;
}

/** A screen that has no monitor, such as a capture window. */
export interface TargetBox {
  readonly id: string;
  readonly name: string;
  readonly resolution: string | undefined;
  readonly selected: boolean;
  readonly detail: string;
}

/**
 * The monitors of the PC and the screens' targets on them, as boxes of one
 * drawing.
 */
export interface DisplayLayoutModel {
  /** The width over the height of the whole arrangement. */
  readonly aspectRatio: number;
  readonly monitors: readonly MonitorBox[];
  readonly targets: readonly TargetBox[];
}

const PERCENT = 100;

function arrangement(monitors: MonitorList) {
  const left = Math.min(...monitors.map(({bounds}) => bounds.x));
  const top = Math.min(...monitors.map(({bounds}) => bounds.y));
  const right = Math.max(
    ...monitors.map(({bounds}) => bounds.x + bounds.width),
  );
  const bottom = Math.max(
    ...monitors.map(({bounds}) => bounds.y + bounds.height),
  );
  return {left, top, width: right - left, height: bottom - top};
}

interface BoxContext {
  readonly whole: ReturnType<typeof arrangement>;
  readonly assignment: ReadonlyMap<string, MonitorInfo>;
  readonly screens: readonly Screen[];
  readonly selected: Screen | undefined;
}

function monitorBox(
  monitor: MonitorInfo,
  {whole, assignment, screens, selected}: BoxContext,
): MonitorBox {
  const {bounds} = monitor;
  const shown = screens.filter(
    screen => assignment.get(screen.id)?.number === monitor.number,
  );
  return {
    number: monitor.number,
    name: monitor.name,
    resolution: pixelSizeText(monitorPixelSize(monitor)),
    left: ((bounds.x - whole.left) / whole.width) * PERCENT,
    top: ((bounds.y - whole.top) / whole.height) * PERCENT,
    width: (bounds.width / whole.width) * PERCENT,
    height: (bounds.height / whole.height) * PERCENT,
    screens: shown.map(screen => screen.name),
    screenIds: shown.map(screen => screen.id),
    control: monitor.hasMainWindow,
    selected: selected !== undefined && shown.includes(selected),
  };
}

function sizeOf(screen: Screen): string | undefined {
  const size = targetSize(screen);
  return size === undefined ? undefined : pixelSizeText(size);
}

function targetBoxes(
  screens: readonly Screen[],
  selected: Screen | undefined,
  assignment: ReadonlyMap<string, MonitorInfo>,
): readonly TargetBox[] {
  return screens
    .filter(
      screen => screen.method !== 'fullscreen' || !assignment.has(screen.id),
    )
    .map(screen => ({
      id: screen.id,
      name: screen.name,
      resolution: sizeOf(screen),
      selected: screen === selected,
      detail:
        screen.method === 'fullscreen'
          ? screen.display === undefined
            ? '모니터 미지정'
            : '연결 끊김'
          : targetByMethod[screen.method],
    }));
}

/**
 * Places one box per monitor like the Windows arrangement, and lists the
 * screens without a monitor apart. `selectedId` marks the selected screen's
 * monitor or target.
 */
export function displayLayout(
  monitors: MonitorList,
  screens: readonly Screen[],
  selectedId: string | undefined,
): DisplayLayoutModel {
  const selected = screens.find(screen => screen.id === selectedId);
  const assignment = monitorAssignment(monitors);
  const ordered = inScreenOrder(screens);
  const targets = targetBoxes(ordered, selected, assignment);
  if (monitors.length === 0) return {aspectRatio: 1, monitors: [], targets};
  const whole = arrangement(monitors);
  return {
    aspectRatio: whole.width / whole.height,
    monitors: monitors.map(monitor =>
      monitorBox(monitor, {whole, assignment, screens: ordered, selected}),
    ),
    targets,
  };
}
