import {NDI_DEFAULT_FPS, type Screen} from '@core/schema/screens/screens';
import type {MonitorList} from '@core/schema/screens/monitors';
import {
  monitorAssignment,
  pictureSizeForScreen,
  UNASSIGNED_TARGET,
  targetByMethod,
} from '@core/screens';
import type {PreviewTarget} from '@renderer/ui/previews/PreviewFrame';

/** A saved screen as the toolbar, the status bar and the 미리보기 name it. */
export interface ScreenSummary {
  readonly pictureSize?: ReturnType<typeof pictureSizeForScreen>;
  readonly id: string;
  readonly icon: string;
  readonly toolbarLabel: string;
  readonly statusLabel: string;
  readonly ndiFps?: number;
  readonly target: string;
  readonly targetKind: PreviewTarget['kind'];
  /** Draws the empty picture green (the 방송 화면). */
  readonly chroma: boolean;
  /** 회중 or 무대; summaries made without it count as 회중. */
  readonly kind?: Screen['kind'] | undefined;
}

/** The toolbar and status bar names of screens, in the order they are given. */
export function summarizeScreens(
  screens: readonly Screen[],
  monitors: MonitorList = [],
): readonly ScreenSummary[] {
  const assignment = monitorAssignment(monitors);
  return screens.map(screen => {
    const display = assignment.get(screen.id) ?? screen.display;
    return {
      pictureSize: pictureSizeForScreen(screen),
      id: screen.id,
      icon:
        screen.method === 'capture' || screen.method === 'ndi'
          ? 'capture'
          : 'mplay',
      toolbarLabel: screen.name,
      statusLabel: screen.name,
      ndiFps: screen.ndi?.fps ?? NDI_DEFAULT_FPS,
      target:
        screen.method === 'fullscreen'
          ? display === undefined
            ? UNASSIGNED_TARGET
            : `모니터 ${display.number} ${display.name}`
          : targetByMethod[screen.method],
      targetKind: screen.method === 'fullscreen' ? 'display' : screen.method,
      kind: screen.kind,
      chroma:
        (screen.previewBackground ?? 'green') === 'green' &&
        screen.kind !== 'stage' &&
        (screen.method === 'capture' || screen.method === 'ndi'),
    };
  });
}
