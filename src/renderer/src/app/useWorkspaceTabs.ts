import type {Workspace} from '@renderer/platform/WorkspaceNavigation';

/** The tabs of the toolbar, one per workspace. */
export type WorkspaceTab = Workspace;

/** What the tabs act with. */
export interface WorkspaceTabActions {
  readonly workspace: Workspace;
  readonly switchTo: (workspace: Workspace) => void;
}

/** The toolbar tab that is on, and a switch to another. */
export function useWorkspaceTabs({workspace, switchTo}: WorkspaceTabActions): {
  readonly tab: WorkspaceTab;
  readonly onTab: (tab: WorkspaceTab) => void;
} {
  return {
    tab: workspace,
    onTab: next => {
      if (next !== workspace) switchTo(next);
    },
  };
}
