import {NOT_IN_THIS_WINDOW} from '@renderer/platform/problemReasons';
import {probeCommand, runCommandAt} from '@renderer/ui/keys/commandProbe';
import {viewModeLabel} from '@renderer/ui/choices/ViewModeSwitch';
import type {slideSurfaceSwitch} from '@renderer/features/slides/rows/SlideSurfaceView';
import {shortcutText} from '@renderer/ui/keys/commandBindings';
import {
  menuAvailability,
  type MenuEntry,
  type MenuItem,
} from '@renderer/ui/menus/menuModel';
import {menuSeparator} from '@renderer/ui/menus/menuRows';
import {
  SHOW_TOOLS,
  showTool,
  type ShowTool,
} from '@renderer/features/tools/showTools';
import type {Workspace} from '@renderer/platform/WorkspaceNavigation';
import {openPalette, openTool, TOOL_COMMANDS} from './showToolCommands';

/**
 * The 이어서 진행 row: a check that shows and flips 환경설정's choice of what
 * next does on the last 장 (on is 다음 항목).
 */
export interface ContinuousRow {
  readonly on: boolean;
  /** Why the row can't change, such as a file of a newer version. */
  readonly reason: string | undefined;
  readonly busyLabel?: string | undefined;
  readonly toggle: () => void;
}

function passageRow(place: Element | null): MenuItem {
  const id = 'bible.focus';
  const probe = probeCommand(id, place);
  return {
    kind: 'item',
    id,
    label: '본문 찾기…',
    meta: shortcutText(id),
    ...menuAvailability(probe.found ? probe.reason : NOT_IN_THIS_WINDOW),
    onSelect: () => {
      window.setTimeout(() => {
        if (place instanceof HTMLElement) place.focus();
        runCommandAt(id, place);
      }, 0);
    },
  };
}

function slideViewRow(
  slides: ReturnType<typeof slideSurfaceSwitch> | undefined,
): MenuItem {
  return {
    kind: 'item',
    id: 'slide-view',
    label: '슬라이드 보기',
    ...menuAvailability(
      slides?.change === undefined ? NOT_IN_THIS_WINDOW : undefined,
    ),
    submenu: (['list', 'grid'] as const).map(mode => ({
      kind: 'item',
      id: mode,
      label: viewModeLabel(mode),
      check: 'radio',
      checked: slides?.mode === mode,
      onSelect: () => slides?.change?.(mode),
    })),
  };
}

/**
 * The 보기 menu, (spec 11): the
 * workspaces, playback, the 진행 도구 tabs, then the other views.
 */
export function viewMenuEntries({
  onWorkspace,
  onMedia,
  fullScreen,
  place = null,
  slides,
}: {
  readonly onWorkspace: ((workspace: Workspace) => void) | undefined;
  readonly onMedia: (() => void) | undefined;
  readonly fullScreen: MenuItem;
  readonly place?: Element | null;
  readonly slides?: ReturnType<typeof slideSurfaceSwitch>;
}): readonly MenuEntry[] {
  return [
    workspaceRow({id: 'show', label: '진행'}, onWorkspace),
    workspaceRow({id: 'prep', label: '준비'}, onWorkspace),
    workspaceRow({id: 'library', label: '라이브러리'}, onWorkspace),
    workspaceRow(
      {id: 'screens', label: '테마', command: 'workspace.themes'},
      onWorkspace,
    ),
    passageRow(place),
    menuSeparator('slide-view'),
    slideViewRow(slides),
    menuSeparator('tools'),
    ...toolRows(onWorkspace),
    menuSeparator('views'),
    {
      kind: 'item',
      id: 'workspace.media',
      label: '미디어',
      command: 'workspace.media',
      meta: shortcutText('workspace.media'),
      ...menuAvailability(
        onMedia === undefined ? NOT_IN_THIS_WINDOW : undefined,
      ),
      onSelect: onMedia,
    },
    {
      kind: 'item',
      id: 'palette',
      command: 'tools.actionPalette',
      label: '동작 팔레트',
      ...menuAvailability(
        onWorkspace === undefined ? NOT_IN_THIS_WINDOW : undefined,
      ),
      onSelect: () => {
        openPalette(onWorkspace);
      },
    },
    menuSeparator('full-screen'),
    fullScreen,
    {
      kind: 'item',
      id: 'reset-columns',
      label: '칸 배치 초기화',
      onSelect: () => window.dispatchEvent(new Event('llp-reset-columns')),
    },
  ];
}

/** The rows of the 보기 menu that belong to 진행. */
export function showViewMenuEntries(
  continuous: ContinuousRow,
  continuousGrid: ContinuousRow,
): readonly MenuEntry[] {
  return [
    {
      kind: 'item',
      id: 'continuous',
      label: '마지막 슬라이드에서 다음 항목으로',
      check: 'checkbox',
      checked: continuous.on,
      busyLabel: continuous.busyLabel,
      ...menuAvailability(continuous.reason),
      onSelect: continuous.toggle,
    },
    {
      kind: 'item',
      id: 'continuous-grid',
      label: '이어서 보여 주기',
      check: 'checkbox',
      checked: continuousGrid.on,
      busyLabel: continuousGrid.busyLabel,
      ...menuAvailability(continuousGrid.reason),
      onSelect: continuousGrid.toggle,
    },
  ];
}

/** The 진행 도구 tabs the 보기 menu opens, in the order of the tabs. */
const VIEW_TOOLS: readonly ShowTool[] = SHOW_TOOLS.map(tool => tool.value);

function workspaceRow(
  row: {
    readonly id: Workspace;
    readonly label: string;
    readonly command?: string;
  },
  onWorkspace: ((workspace: Workspace) => void) | undefined,
): MenuItem {
  const command = row.command ?? `workspace.${row.id}`;
  return {
    kind: 'item',
    id: command,
    label: row.label,
    meta: shortcutText(command),
    command,
    ...menuAvailability(
      onWorkspace === undefined ? NOT_IN_THIS_WINDOW : undefined,
    ),
    onSelect: () => onWorkspace?.(row.id),
  };
}

function toolRows(
  onWorkspace: ((workspace: Workspace) => void) | undefined,
): readonly MenuItem[] {
  return VIEW_TOOLS.map(tool => ({
    kind: 'item',
    id: `tool.${tool}`,
    command: TOOL_COMMANDS[tool],
    label: showTool(tool).label,
    ...menuAvailability(
      onWorkspace === undefined ? NOT_IN_THIS_WINDOW : undefined,
    ),
    onSelect: () => {
      openTool(tool, onWorkspace);
    },
  }));
}
