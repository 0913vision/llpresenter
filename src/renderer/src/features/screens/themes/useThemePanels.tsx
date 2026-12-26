import {useLive} from '@renderer/session/live';
import type {Notice} from '@renderer/ui/popups/notices';
import {useThemeSurfaces} from './ThemeCanvas';
import type {ThemeLeaveGuard} from './saving/themeLeaveGuard';
import {ThemeProperties} from './properties/ThemeProperties';
import {ThemeSaveDialogs} from './saving/ThemeSaveDialogs';
import {useThemeEditor} from './useThemeEditor';

/**
 * The parts of the theme editor for the screens window: its surfaces, the
 * properties pane, its save questions, and whether everything has loaded.
 * The questions sit outside the workspace frame: the leave question outlives
 * the switch that hides the frame, and a hidden frame keeps its last drawing.
 */
export function useThemePanels(
  active: boolean,
  onProblem: ((notice: Notice) => void) | undefined,
  options: {
    readonly leaveGuard?: ThemeLeaveGuard | undefined;
    readonly store?:
      import('@renderer/ui/panels/useRowLayout').RowSizeStore | undefined;
    readonly sizeClass?:
      import('@core/schema/app/appConfig').SizeClass | undefined;
  } = {},
) {
  const {leaveGuard} = options;
  const model = useThemeEditor(active, onProblem, leaveGuard);
  const liveId = useLive(view => view.state?.themeOutput?.theme.id);
  const surfaces = useThemeSurfaces(model, liveId, options);
  return {
    ...surfaces,
    ready:
      ((model.document !== null && model.list !== null) ||
        model.themesFailed ||
        window.llp === undefined) &&
      model.screensReady,
    right: <ThemeProperties model={model} />,
    questions: <ThemeSaveDialogs model={model} />,
  };
}
