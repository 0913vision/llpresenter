import type {SongId} from '@core/schema/common/ids';
import {restoreShowFocus} from '@renderer/platform/restoreWorkspaceFocus';
import {PopoverFocus} from '@renderer/ui/popups/Popover';
import {Suspense, useEffect, useState, type JSX} from 'react';
import {MediaBin} from '@renderer/features/media/MediaBin';
import type {MediaApi} from '@renderer/features/media/mediaLibrary';
import {
  MediaViewProvider,
  useHasMediaView,
} from '@renderer/features/media/MediaViewProvider';
import {classNames} from '@renderer/ui/classNames';
import type {Notice} from '@renderer/ui/popups/notices';
import {
  useLibraryPanels,
  usePrepPanels,
  type PrepBinding,
} from '../../workspaces/prepPanels';
import {useUndoReveal} from './useUndoReveal';
import {KeptFrame} from './KeptFrame';
import type {ThemeLeaveGuard} from '@renderer/features/screens/themes/saving/themeLeaveGuard';
import {useScreensPanels} from '../../workspaces/screensPanels';
import {
  HiddenShowCommands,
  ShowShortcuts,
  useShowPanels,
} from '../../workspaces/showPanels';
import {ColumnGap} from '../columns/ColumnGap';
import {SidebarCollapseButton, useSidebarToggle} from './SidebarToggle';
import type {ColumnWidthStore} from '../columns/columnWidthStore';
import {useColumnLayout} from '../columns/useColumnLayout';
import type {SidebarCollapse} from './useSidebarCollapse';
import {logPanelProblem, type WorkspacePanels} from './WorkspacePanel';
import {WorkspaceColumns} from './WorkspaceColumns';
import {ResizeGap} from '@renderer/ui/panels/ResizeGap';
import {useRowLayout} from '@renderer/ui/panels/useRowLayout';
import styles from './Workspace.module.css';
import {
  ShowSlideEntry,
  useShowPanelNavigation,
} from '@renderer/features/presentation/keyboard/showPanelNavigation';
import type {PrepTarget} from '@renderer/session/prepTarget';
import {
  ShownItemProvider,
  useShownItemId,
} from '@renderer/session/show/shownItem';
import {undoTimeline} from '@renderer/platform/undo/undoTimeline';
import {useWorkspaceServiceHistory} from './useWorkspaceServiceHistory';
import type {Workspace as WorkspaceId} from '@renderer/platform/WorkspaceNavigation';
import type {SizeClass} from '@core/schema/app/appConfig';
import {useRevealLibraryShortcut} from '@renderer/features/presentation/keyboard/revealLibraryShortcut';

/** 실행 취소 follows the workspace on screen. */
function useWorkspaceUndo(visible: WorkspaceId): void {
  useEffect(() => {
    undoTimeline.showTab(visible);
  }, [visible]);
}

/**
 * The three-column frame shared by all workspaces. Each workspace's panels
 * come from its own file in `app/workspaces/`; the frame keeps every
 * workspace built while another one shows.
 */
export function Workspace({
  id,
  orderFocus,
  prepItemId,
  sizeClass,
  store,
  onProblem,
  onOpenPrep,
  onShowInLibrary,
  onRevealSong,
  prep,
  prepTarget = null,
  warningHeight = 0,
  mediaVisible = true,
  onMediaOpenChange,
  mediaApi,
  initialNotesPaneCollapsed = false,
  sidebar,
  themeLeave,
}: {
  readonly id: WorkspaceId;
  readonly orderFocus?: number | undefined;
  readonly prepItemId?: string | null | undefined;
  readonly sizeClass: SizeClass;
  readonly store: ColumnWidthStore;
  readonly onProblem?: ((notice: Notice) => void) | undefined;
  readonly onOpenPrep?:
    ((itemId: string, position?: number) => void) | undefined;
  readonly onShowInLibrary?: ((songId: SongId) => void) | undefined;
  readonly onRevealSong?: ((songId: SongId) => Promise<void>) | undefined;
  readonly prep?: PrepBinding | undefined;
  readonly prepTarget?: PrepTarget | null | undefined;
  readonly warningHeight?: number;
  readonly mediaVisible?: boolean | undefined;
  readonly onMediaOpenChange?: ((open: boolean) => void) | undefined;
  readonly mediaApi?: MediaApi | undefined;
  readonly initialNotesPaneCollapsed?: boolean | undefined;
  readonly sidebar?: SidebarCollapse | undefined;
  readonly themeLeave?: ThemeLeaveGuard | undefined;
}): JSX.Element {
  // NOTE(0913vision): 라이브러리 lays out as 준비 does: the same column widths,
  // the same keys and the same media bin.
  const layoutOf = (workspace: WorkspaceId): WorkspaceId =>
    workspace === 'library' ? 'prep' : workspace;
  const right = layoutOf(id) === 'prep' ? 'prepRight' : 'right';
  const problem = onProblem ?? logPanelProblem;
  const toggle = useSidebarToggle(sidebar);
  const {gridRef, drag} = useColumnLayout({
    sizeClass,
    store,
    right,
    leftCollapsed: toggle.collapsed,
  });
  const screens = useScreensPanels({
    sizeClass,
    store,
    active: true,
    onProblem,
    leaveGuard: themeLeave,
  });
  const [notesPaneCollapsed, setNotesPaneCollapsed] = useState(
    initialNotesPaneCollapsed,
  );
  const notesPane = {
    collapsed: notesPaneCollapsed,
    sizeClass,
    store,
    onCollapsedChange: (collapsed: boolean): void => {
      setNotesPaneCollapsed(collapsed);
      prep?.api.ui.setRememberedView({notesPaneCollapsed: collapsed});
    },
  };
  const [lastVisible, setLastVisible] = useState<WorkspaceId>('show');
  const visibleId = id === 'screens' && !screens.ready ? lastVisible : id;
  if (visibleId !== lastVisible) setLastVisible(visibleId);
  const showVisible = visibleId === 'show';
  useWorkspaceServiceHistory(visibleId !== 'screens', problem);
  useUndoReveal(onShowInLibrary, visibleId);
  useWorkspaceUndo(visibleId);
  // NOTE(0913vision): 진행 stays built, hidden, while another workspace
  // shows, so going back to 진행 shows its panels in the next frame instead of
  // building them again.
  const navigation = useShowPanelNavigation(gridRef, showVisible);
  const show = useShowPanels({
    active: true,
    sizeClass,
    onProblem,
    onOpenPrep,
    onShowInLibrary,
    sidebarAction: toggle.collapsible ? (
      <SidebarCollapseButton
        claimFocus={toggle.claimFocus}
        onPress={(button, keyboard) => toggle.toggle(true, button, keyboard)}
      />
    ) : null,
  });
  const prepPanels = usePrepPanels({
    prep,
    target: prepTarget,
    selectedItem: prepItemId,
    notesPane,
    onProblem,
    onOpenPrep,
    onShowInLibrary,
  });
  const libraryPanels = useLibraryPanels({prep, onProblem, notesPane});
  const hasMediaView = useHasMediaView();
  const api = mediaApi ?? prep?.api ?? window.llp;
  const mediaShown = visibleId !== 'screens' && api !== undefined;
  const mediaOpen = mediaShown && mediaVisible;
  const mediaRows = useRowLayout({
    container: gridRef,
    store,
    sizeClass,
    layoutKey: 'media',
    enabled: mediaOpen,
    fill: 'first',
  });
  // NOTE(0913vision): null is 준비 showing no item, apart from undefined,
  // which leaves the item the app opened.
  const prepShown =
    prepPanels.shownItem === undefined ? prepItemId : prepPanels.shownItem;
  const shownItem = useShownItemId();
  useRevealLibraryShortcut(
    visibleId,
    visibleId === 'prep' ? (prepShown ?? null) : shownItem,
    onRevealSong,
  );
  const columnFrame = (
    workspace: WorkspaceId,
    panels: WorkspacePanels,
    {collapsed = false, visible = true} = {},
  ): JSX.Element => (
    <WorkspaceColumns
      workspace={workspace}
      panels={panels}
      collapsed={collapsed}
      visible={visible}
      sizeClass={sizeClass}
      store={store}
      drag={drag}
      toggle={toggle}
      warningHeight={warningHeight}
    />
  );
  const frame = (
    <main
      ref={gridRef}
      data-workspace-layout={layoutOf(visibleId)}
      onKeyDown={navigation.onKeyDown}
      className={classNames(
        styles.workspace,
        mediaShown && styles.mediaAvailable,
        mediaOpen && styles.mediaOpen,
      )}
    >
      {showVisible ? (
        <ShowShortcuts onProblem={problem} />
      ) : (
        <HiddenShowCommands />
      )}
      <div data-resize-panel="media.upper" className={styles.frames}>
        <KeptFrame
          workspace="show"
          visible={showVisible}
          orderFocus={orderFocus}
        >
          <Suspense fallback={null}>
            {columnFrame('show', show, {
              collapsed: toggle.collapsed,
              visible: showVisible,
            })}
          </Suspense>
        </KeptFrame>
        <KeptFrame
          workspace="prep"
          visible={visibleId === 'prep'}
          orderFocus={orderFocus}
        >
          <ShownItemProvider shownItem={prepShown}>
            {columnFrame('prep', prepPanels, {visible: visibleId === 'prep'})}
          </ShownItemProvider>
        </KeptFrame>
        <KeptFrame workspace="library" visible={visibleId === 'library'}>
          {columnFrame('prep', libraryPanels, {
            visible: visibleId === 'library',
          })}
        </KeptFrame>
        <KeptFrame workspace="screens" visible={visibleId === 'screens'}>
          {columnFrame('screens', screens, {visible: visibleId === 'screens'})}
        </KeptFrame>
      </div>
      {show.notesPortal}
      {screens.questions}
      {mediaOpen ? (
        <ResizeGap
          axis="row"
          name="media.bin"
          begin={() => mediaRows.begin(0)}
          disabled={!mediaRows.canResize(0)}
        />
      ) : null}
      {mediaShown ? (
        <PopoverFocus value={showVisible ? restoreShowFocus : undefined}>
          <MediaBin
            workspace={layoutOf(visibleId) === 'prep' ? 'prep' : 'show'}
            open={mediaOpen}
            onOpenChange={onMediaOpenChange}
            onProblem={problem}
            rowStore={store}
            sizeClass={sizeClass}
            columnGap={column => (
              <ColumnGap
                column={column === 'right' ? right : column}
                drag={drag}
              />
            )}
          />
        </PopoverFocus>
      ) : null}
    </main>
  );
  const content =
    api === undefined || hasMediaView ? (
      frame
    ) : (
      <MediaViewProvider
        api={api}
        active={visibleId !== 'screens'}
        onProblem={problem}
      >
        {frame}
      </MediaViewProvider>
    );
  return (
    <ShowSlideEntry value={navigation.slideEntry}>{content}</ShowSlideEntry>
  );
}
