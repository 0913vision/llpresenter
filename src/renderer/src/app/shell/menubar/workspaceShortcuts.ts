import {commandBindingStore} from '@renderer/ui/keys/commandBindings';
import {commandBindings, matchesBinding} from '@core/shortcuts';
import {SHOW_TOOLS} from '@renderer/features/tools/showTools';
import type {Workspace} from '@renderer/platform/WorkspaceNavigation';
import type {WindowShortcut} from '@renderer/ui/keys/commandDispatcher';
import {isTextField} from '@renderer/ui/keys/keyOwnership';
import {openPalette, openTool, TOOL_COMMANDS} from './showToolCommands';

/** What the workspace shortcuts do, and what decides the 진행 key. */
interface WorkspaceActions {
  readonly onWorkspace: (workspace: Workspace) => void;
  readonly onTab: (workspace: Workspace) => void;
  readonly onMedia: () => void;
  readonly imported: boolean;
  readonly editingSong?: boolean;
}

function allowsTabSwitch(event: KeyboardEvent): boolean {
  return !/^Digit\d$/.test(event.code) || !isTextField(event);
}

/** Workspace tab and window defaults, with song-save precedence. */
export function workspaceShortcuts({
  onWorkspace,
  onTab,
  onMedia,
  imported,
  editingSong = false,
}: WorkspaceActions): readonly WindowShortcut[] {
  return [
    {
      id: 'workspace.show',
      when: event =>
        allowsTabSwitch(event) &&
        ((!imported && !editingSong) ||
          !commandBindings(
            imported ? 'import.save' : 'songWindow.save',
            commandBindingStore.get(),
          ).some(binding => matchesBinding(event, binding))),
      run: () => onTab('show'),
    },
    {id: 'workspace.prep', when: allowsTabSwitch, run: () => onTab('prep')},
    {
      id: 'workspace.library',
      when: allowsTabSwitch,
      run: () => onTab('library'),
    },
    {
      id: 'workspace.themes',
      when: allowsTabSwitch,
      run: () => onTab('screens'),
    },
    {id: 'workspace.screens', run: () => window.llp?.window.openScreens()},
    {id: 'app.preferences', run: () => window.llp?.window.openPreferences()},
    ...SHOW_TOOLS.map(tool => ({
      id: TOOL_COMMANDS[tool.value],
      run: () => openTool(tool.value, onWorkspace),
    })),
    {id: 'tools.actionPalette', run: () => openPalette(onWorkspace)},
    {
      id: 'workspace.media',
      run: onMedia,
    },
  ];
}
