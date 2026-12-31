import {focusSlideGrid} from '@renderer/features/presentation/focusSlideGrid';
import {restoreWorkspaceFocus} from '@renderer/platform/restoreWorkspaceFocus';
import {connectVerseNotices} from '@renderer/features/bible/adjacent/verseLookup';
import {
  PanelBoundary,
  PanelFailureContext,
} from '@renderer/ui/panels/PanelBoundary';
import {logPanelFailure} from './panelFailures';
import {requestServicePicker} from '@renderer/features/service/order/picker/servicePickerRequests';
import {useAudioOutputs} from '@renderer/features/preferences/useAudioOutputs';
import {ShownItemProvider} from '@renderer/session/show/shownItem';
import {NumberJumpOverlay} from '@renderer/features/presentation/keyboard/NumberJumpOverlay';
import {useMonitors} from '@renderer/features/screens/useMonitors';
import {AudioShortcuts} from '@renderer/features/tools/audio/AudioShortcuts';
import {MediaViewProvider} from '@renderer/features/media/MediaViewProvider';
import {ToolObjectShortcuts} from '@renderer/features/tools/ToolObjectShortcuts';
import {QuickObjectShortcuts} from '@renderer/features/quick/QuickObjectShortcuts';
import {Labels} from '@renderer/features/labels/labels';
import {usePrepActions} from './usePrepActions';
import {useWorkspaceTabs} from './useWorkspaceTabs';
import {useWorkspaceSwitch} from './useWorkspaceSwitch';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type JSX,
} from 'react';
import type {UiState} from '@core/schema/app/uiState';
import type {ColumnWidthStore} from '@renderer/app/shell/columns/columnWidthStore';
import {useClearKeys} from '@renderer/features/presentation/keyboard/clearKeys';
import {useLiveStateShortcuts} from '@renderer/features/tools/useLiveStateShortcuts';
import {MenuBar} from '@renderer/app/shell/menubar/MenuBar';
import {ScreenSummariesProvider} from '@renderer/platform/screens/ScreenSummaries';
import {StatusBar} from '@renderer/app/shell/StatusBar';
import {
  outputWarningCards,
  useOutputWarnings,
  warningScreens,
} from '@renderer/platform/screens/outputWarnings';
import {
  PrepItemNavigation,
  WorkspaceNavigation,
} from '@renderer/platform/WorkspaceNavigation';
import {watchInputModality} from '@renderer/ui/keys/inputModality';
import {NotificationStack} from '@renderer/ui/popups/Notification';
import {Toolbar} from '@renderer/app/shell/toolbar/Toolbar';
import {useSizeClass} from '@renderer/ui/panels/useSizeClass';
import {useMediaStripVisibility} from '@renderer/app/shell/useMediaStripVisibility';
import {useSidebarCollapse} from '@renderer/app/shell/workspace/useSidebarCollapse';
import {useUiZoomKeys} from '@renderer/app/shell/uiZoomKeys';
import {useShortcutSettings} from '@renderer/platform/shortcuts/useShortcutSettings';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {workspaceShortcuts} from '@renderer/app/shell/menubar/workspaceShortcuts';
import {Workspace} from '@renderer/app/shell/workspace/Workspace';
import type {ControlSession} from './controlSession';
import {RecoveryPrompt} from './recovery/RecoveryPrompt';
import {useRecovery} from './recovery/useRecovery';
import {SavingDialog} from './SavingDialog';
import {useOutputNotices} from './notifications/useOutputNotices';
import {usePlaybackNotices} from './notifications/usePlaybackNotices';
import {SkippedBackupDialog} from './notifications/SkippedBackupDialog';
import {
  useProblemNotices,
  type SkippedSelection,
} from './notifications/useProblemNotices';
import {ControlWindow} from './ControlWindow';
import {useLaunchReady} from './useLaunchReady';
import {UPDATE_NOTICE_KEY, useUpdate} from './update/useUpdate';
import {addNotice} from '@renderer/ui/popups/notices';
import {NoticeHistoryButton, useRememberNotice} from './shell/NoticeHistory';
import {BiblePassages} from '@renderer/features/bible/BiblePassages';
import {ServicePictures} from './ServicePictures';
import {BibleInsertionReview} from '@renderer/features/bible/split/BibleInsertionReview';
import {LoadReadiness, LoadReadinessContext} from '@renderer/ui/loadReadiness';
import {useShow} from '@renderer/session/show/showStore';
import {SlideNotesProvider} from './slideNotes/SlideNotesProvider';
import {openTool} from './shell/menubar/showToolCommands';
import {useRunningWork} from './useRunningWork';
import {useApiSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import {defaultPreferences} from '@core/schema/app/preferences';

function noSubscription(): () => void {
  return () => undefined;
}

interface AppProps {
  readonly columnWidthStore: ColumnWidthStore;
  readonly session: ControlSession;
  readonly uiState?: UiState | undefined;
}

/** The control window: the menu bar, the toolbar, and 진행, 준비 and 화면 설정. */
export function App(props: AppProps): JSX.Element {
  const [readiness] = useState(() => new LoadReadiness());
  return (
    <PanelFailureContext value={logPanelFailure}>
      <LoadReadinessContext value={readiness}>
        <SlideNotesProvider>
          <AppContent {...props} readiness={readiness} />
        </SlideNotesProvider>
      </LoadReadinessContext>
    </PanelFailureContext>
  );
}

function AppContent(
  props: AppProps & {readonly readiness: LoadReadiness},
): JSX.Element {
  const monitors = useMonitors();
  return (
    <ScreenSummariesProvider
      onProblem={props.session.report}
      monitors={monitors}
    >
      <ControlApp {...props} />
    </ScreenSummariesProvider>
  );
}

/**
 * What the status bar says about saving: that the files are being saved as
 * the window closes, or that a save failed.
 */
function useSaveState(
  session: ControlSession,
  openBackup: (selection: SkippedSelection) => void,
): 'saving' | 'failed' | undefined {
  const saveFailed = useProblemNotices(session.api, session, openBackup);
  const closeView = useSyncExternalStore(
    session.closeFlush?.subscribe ?? noSubscription,
    session.closeFlush?.getSnapshot ?? (() => 'hidden' as const),
  );
  if (closeView === 'saving') return 'saving';
  return saveFailed || closeView === 'failed' ? 'failed' : undefined;
}

function ControlApp({
  columnWidthStore,
  session,
  uiState = {},
  readiness,
}: AppProps & {readonly readiness: LoadReadiness}): JSX.Element {
  const recovery = useRecovery(session.api, session.report);
  const sizeClass = useSizeClass();
  const mediaStrip = useMediaStripVisibility(uiState.mediaStrip, session.api);
  const sidebar = useSidebarCollapse(sizeClass, uiState.layout, session.api);
  const serviceName = useShow(view => view.serviceName);
  const warningMap = useOutputWarnings(state => state.warnings);
  const warnings = useMemo(() => warningScreens(warningMap), [warningMap]);
  useAudioOutputs();
  const {
    workspace,
    shownFrame,
    savedPrepItem,
    themeLeave,
    backTarget,
    back,
    dialog: backDialog,
    switchTo: onWorkspace,
    orderFocus,
  } = useWorkspaceSwitch(session.api);
  const shownWorkspace = shownFrame.workspace;
  const [focusSearch, setFocusSearch] = useState(false);
  const searchFocused = useCallback(() => setFocusSearch(false), []);
  const notices = useSyncExternalStore(session.subscribe, session.getNotices);
  const resumeAfterUpdate = useCallback(() => session.resume(), [session]);
  const update = useUpdate(session.api?.update, resumeAfterUpdate);
  useRememberNotice(session, update.notice);
  const [warningHeight, setWarningHeight] = useState(0);
  const onMedia = (): void => {
    if (workspace === 'screens') onWorkspace('show');
    mediaStrip.setVisible(workspace === 'screens' || !mediaStrip.visible);
  };
  const textImport = session.api?.textImport;
  const prepActions = usePrepActions(session, shownWorkspace);
  const tabs = useWorkspaceTabs({
    workspace: shownWorkspace,
    switchTo: onWorkspace,
  });
  useShortcutSettings(session.api);
  useWindowShortcuts([
    ...workspaceShortcuts({
      onWorkspace,
      onTab: tabs.onTab,
      onMedia,
      imported: prepActions.imported,
      editingSong: prepActions.editingSong,
    }),
    {
      id: 'search.focus',
      run: () => {
        if (workspace === 'screens') onWorkspace('show');
        setFocusSearch(true);
      },
    },
    {
      id: 'import.textFile',
      when: () => prepActions.canImport,
      run: () => prepActions.importSong('file'),
    },
  ]);
  useClearKeys();
  useLiveStateShortcuts();
  useUiZoomKeys();
  useEffect(() => connectVerseNotices(session), [session]);
  useEffect(() => watchInputModality(window), []);
  useOutputNotices(session.api, session);
  usePlaybackNotices(session.api, session);
  useLaunchReady(session.api, readiness);
  useRunningWork(session.api);
  const [backup, setBackup] = useState<SkippedSelection>();
  const saveState = useSaveState(session, setBackup);
  const preferences = useApiSettingsDocument({
    api: session.api,
    name: 'preferences',
    title: '환경설정',
    onProblem: session.report,
  });
  const clockPosition =
    preferences?.value.general?.clockPosition ??
    defaultPreferences.general.clockPosition;
  const content = (
    <ControlWindow size={sizeClass}>
      <BiblePassages />
      <ServicePictures />
      <BibleInsertionReview />
      <NumberJumpOverlay />
      <ToolObjectShortcuts api={session.api} onProblem={session.report} />
      <QuickObjectShortcuts api={session.api} onProblem={session.report} />
      <AudioShortcuts onProblem={session.report} />
      {update.dialog}
      <PanelBoundary label="메뉴 모음">
        <MenuBar
          onWorkspace={tabs.onTab}
          onMedia={onMedia}
          clipboardAvailable={
            textImport && (() => textImport.clipboardAvailable())
          }
          onImportText={
            prepActions.canImport ? prepActions.importSong : undefined
          }
          onNewSong={
            session.api === undefined ? undefined : prepActions.newSong
          }
          onNewHymn={
            session.api === undefined ? undefined : prepActions.newHymn
          }
          title={serviceName}
          onProblem={session.report}
          warnings={warnings}
          onShowWarning={screenId => {
            for (const notice of outputWarningCards(screenId)) {
              session.report(notice);
            }
          }}
        />
      </PanelBoundary>
      <PanelBoundary label="도구 모음">
        <Toolbar
          focusSearch={focusSearch}
          onSearchFocused={searchFocused}
          sizeClass={sizeClass}
          showClock={clockPosition === 'toolbar'}
          workspace={tabs.tab}
          onWorkspace={tabs.onTab}
          backTarget={backTarget}
          onBack={back}
          onProblem={session.report}
          onOpenPrepSong={prepActions.openSong}
        />
      </PanelBoundary>
      <ShownItemProvider shownItem={shownFrame.item}>
        <Workspace
          orderFocus={orderFocus}
          id={shownWorkspace}
          prepItemId={
            shownWorkspace === 'prep' ? shownFrame.item : savedPrepItem
          }
          sizeClass={sizeClass}
          store={columnWidthStore}
          onShowInLibrary={prepActions.openSong}
          onRevealSong={prepActions.revealSong}
          onProblem={session.report}
          prep={prepActions.prep}
          prepTarget={shownFrame.prep}
          onOpenPrep={prepActions.onOpenPrep}
          warningHeight={warningHeight}
          mediaVisible={mediaStrip.visible}
          onMediaOpenChange={mediaStrip.setVisible}
          mediaApi={session.api}
          initialNotesPaneCollapsed={uiState.notesPaneCollapsed}
          sidebar={sidebar}
          themeLeave={themeLeave}
        />
      </ShownItemProvider>
      <PanelBoundary label="상태 표시줄">
        <StatusBar
          showClock={clockPosition === 'bottom'}
          standby={recovery.offer !== null}
          saveState={saveState}
          end={<NoticeHistoryButton session={session} />}
          onOpenWork={place => {
            switch (place) {
              case 'youtubePreferences':
                window.llp?.window.openPreferences('youtube');
                break;
              case 'servicePicker':
                requestServicePicker(() => onWorkspace('show'));
                break;
              case 'youtube':
                openTool('youtube', onWorkspace);
                break;
              case 'media':
                if (workspace === 'screens') onWorkspace('show');
                mediaStrip.setVisible(true);
                break;
              case 'library':
              case 'show':
                onWorkspace(place);
                break;
            }
          }}
        />
      </PanelBoundary>
      {prepActions.surface}
      {backDialog}
      {backup && session.api ? (
        <SkippedBackupDialog
          key={backup.backup.id}
          selection={backup}
          api={session.api}
          onProblem={session.report}
          onClose={() => setBackup(undefined)}
          showSong={prepActions.showSong}
        />
      ) : null}
      <RecoveryPrompt recovery={recovery} />
      <NotificationStack
        fallbackFocus={
          shownWorkspace === 'show'
            ? focusSlideGrid
            : () => restoreWorkspaceFocus({tab: shownWorkspace})
        }
        notices={
          update.notice === null ? notices : addNotice(notices, update.notice)
        }
        compact={sizeClass === 'narrow'}
        onClose={key =>
          key === UPDATE_NOTICE_KEY ? update.dismiss() : session.dismiss(key)
        }
        onWarningHeightChange={setWarningHeight}
      />
      {session.closeFlush === undefined ? null : (
        <SavingDialog closeFlush={session.closeFlush} />
      )}
    </ControlWindow>
  );
  return (
    <Labels value={session.labels ?? null}>
      <WorkspaceNavigation value={onWorkspace}>
        <PrepItemNavigation value={prepActions.onOpenPrep}>
          {session.api === undefined ? (
            content
          ) : (
            <MediaViewProvider
              api={session.api}
              active={shownWorkspace !== 'screens'}
              onProblem={session.report}
            >
              {content}
            </MediaViewProvider>
          )}
        </PrepItemNavigation>
      </WorkspaceNavigation>
    </Labels>
  );
}
