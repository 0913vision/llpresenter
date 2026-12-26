import type {JSX} from 'react';
import type {ThemeLeaveGuard} from '@renderer/features/screens/themes/saving/themeLeaveGuard';
import {useThemePanels} from '@renderer/features/screens/themes/useThemePanels';
import type {Notice} from '@renderer/ui/popups/notices';
import type {WorkspacePanels} from '../shell/workspace/WorkspacePanel';

const COLUMNS = [['테마'], ['테마 편집'], ['테마 속성']] as const;

/** Composes the theme list, shared canvas, and screen/element properties. */
export function useScreensPanels({
  active,
  store,
  sizeClass,
  onProblem,
  leaveGuard,
}: {
  readonly store?: import('@renderer/ui/panels/useRowLayout').RowSizeStore;
  readonly sizeClass?: import('@core/schema/app/appConfig').SizeClass;
  readonly active: boolean;
  readonly onProblem: ((notice: Notice) => void) | undefined;
  readonly leaveGuard?: ThemeLeaveGuard | undefined;
}): WorkspacePanels & {
  readonly ready: boolean;
  /** The theme save questions, drawn outside the workspace frame. */
  readonly questions: JSX.Element;
} {
  const panels = useThemePanels(active, onProblem, {
    leaveGuard,
    store,
    sizeClass,
  });
  return {
    ready: panels.ready,
    questions: panels.questions,
    columns: COLUMNS,
    partsOf: title => ({
      embedded:
        title === '테마'
          ? panels.left
          : title === '테마 편집'
            ? panels.canvas
            : panels.right,
    }),
  };
}
