import {useBundleSelection} from '@renderer/session/bundleSelection';
import {useOpenService} from '@renderer/session/service/openService';
import {transferBundle} from '@renderer/session/bundle';
import {logFailure} from '@renderer/platform/logFailure';
import {HistoryButtons} from './HistoryButtons';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {slideSurfaceSwitch} from '@renderer/features/slides/rows/SlideSurfaceView';
import {useMenuShortcuts} from '@renderer/ui/menus/useMenuShortcuts';
import {MenuWarmup} from '@renderer/ui/menus/MenuWarmup';
import {useEffect, useState, type JSX} from 'react';
import type {AppInfo} from '@contracts/ipc/window';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import type {TextImportReadRequest} from '@core/schema/songs/textImport';
import {useServiceActions} from '@renderer/features/service/list/useServiceActions';
import {requestServicePicker} from '@renderer/features/service/order/picker/servicePickerRequests';
import {Menu} from '@renderer/ui/menus/Menu';
import type {MenuEntry} from '@renderer/ui/menus/menuModel';
import {openOnArrowDown} from '@renderer/ui/menus/menuButton';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {useButtonPress} from '@renderer/ui/buttons/press';
import type {Notice} from '@renderer/ui/popups/notices';
import {OutputMenuList} from './OutputMenuList';
import {editMenuEntries} from './editMenuEntries';
import {fileMenuEntries} from './fileMenuEntries';
import {
  useMenuBarEntryKeys,
  useMenuBarNavigation,
  type MenuBarNavigation,
} from './menuBarNavigation';
import {useOutsideFocus} from './outsideFocus';
import {windowMenuEntries} from './windowMenuEntries';
import {useFileMediaImport} from './useFileMediaImport';
import {singleLineName} from '@core/common/singleLineName';
import styles from './MenuBar.module.css';
import {WindowControls} from './WindowControls';
import {useClipboardAvailability} from './useClipboardAvailability';
import {
  showViewMenuEntries,
  viewMenuEntries,
  type ContinuousRow,
} from './viewMenuEntries';
import {
  developerModeEnabled,
  usePreferenceEdits,
  type PreferenceEdits,
} from '@renderer/features/preferences/usePreferenceEdits';
import type {Preferences, PreferencesFile} from '@core/schema/app/preferences';
import {fullScreenRow, useFullScreen} from './viewToggles';
import {focusMenu} from '@renderer/ui/menus/useMenuNavigation';
import type {Workspace} from '@renderer/platform/WorkspaceNavigation';
import {
  PLUGIN_MENU,
  pluginMenuEntries,
} from '@renderer/features/plugins/pluginMenuEntries';
import {runPlugin, usePlugins} from '@renderer/features/plugins/usePlugins';
import {helpMenuEntries} from './helpMenuEntries';

const EDIT_MENU = '편집';
const WINDOW_MENU = '창';
const HELP_MENU = '도움말';
const OUTPUT_MENU = '출력';
const FILE_MENU = '파일';
const VIEW_MENU = '보기';
const SHOW_MENU = '진행';
const PREFERENCES_LOADING = '환경설정 불러오는 중';

type ImportText = (
  source:
    | TextImportReadRequest['source']
    | 'powerpoint'
    | 'powerpoint-images'
    | 'score',
) => void;
type MenuName =
  | typeof FILE_MENU
  | typeof EDIT_MENU
  | typeof VIEW_MENU
  | typeof SHOW_MENU
  | typeof OUTPUT_MENU
  | typeof PLUGIN_MENU
  | typeof WINDOW_MENU
  | typeof HELP_MENU;

interface ActiveMenu {
  readonly name: MenuName;
  readonly anchor: HTMLButtonElement;
  readonly openedByHover: boolean;
}

interface MenuControl {
  readonly keys: MenuBarKeys;
  readonly anchor: HTMLButtonElement | null;
  readonly open: (anchor: HTMLButtonElement) => void;
  readonly toggle: (anchor: HTMLButtonElement) => void;
  readonly hover: (anchor: HTMLButtonElement) => void;
  readonly close: () => void;
  readonly returnTo: HTMLElement | undefined;
}

/** A screen whose warning still holds, for the 출력 menu. */
export interface WarningScreen {
  readonly screenId: string;
  /** The full screen name, such as 무대 화면. */
  readonly screenName: string;
}

const MENU_NAMES = [
  FILE_MENU,
  EDIT_MENU,
  VIEW_MENU,
  SHOW_MENU,
  OUTPUT_MENU,
  PLUGIN_MENU,
  WINDOW_MENU,
  HELP_MENU,
] as const;

interface MenuBarKeys {
  readonly bar: MenuBarNavigation<MenuName>;
  /** Gives focus back to where it was before the bar took it. */
  readonly leave: () => void;
}

function MenuTrigger({
  label,
  control,
}: {
  readonly label: MenuName;
  readonly control: MenuControl;
}): JSX.Element {
  const {keys} = control;
  const expanded = control.anchor !== null;
  const press = useButtonPress<HTMLButtonElement>({
    disabled: false,
    onPress: event => control.toggle(event.currentTarget),
    onKeyDown: event => {
      if (keys.bar.onBarKey(label, event)) return;
      if (event.key === 'Escape' && !expanded && !hasModifier(event)) {
        event.preventDefault();
        keys.leave();
        return;
      }
      openOnArrowDown(event, {
        expanded,
        onExpandedChange: next => {
          if (next) control.open(event.currentTarget);
          else control.close();
        },
      });
    },
  });
  return (
    <button
      {...press}
      {...keys.bar.stopProps(label)}
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      aria-expanded={expanded}
      className={styles.menu}
      onPointerEnter={event => control.hover(event.currentTarget)}
    >
      {label}
    </button>
  );
}

function FileMenu({
  onProblem,
  onImportText,
  onNewSong,
  onNewHymn,
  onWorkspace,
  control,
  clipboard,
}: {
  readonly onProblem: (notice: Notice) => void;
  readonly onWorkspace: ((workspace: Workspace) => void) | undefined;
  readonly onImportText: ImportText | undefined;
  readonly onNewSong: (() => void) | undefined;
  readonly onNewHymn: (() => void) | undefined;
  readonly control: MenuControl;
  readonly clipboard: ReturnType<typeof useClipboardAvailability>['status'];
}): JSX.Element {
  const {anchor} = control;
  const actions = useServiceActions({onProblem, onOpen: control.close});
  const media = useFileMediaImport(onProblem);
  const songs = useBundleSelection(state => state.songs);
  const hasService = useOpenService(state => state.service !== null);
  const entries = fileMenuEntries({
    bundle: window.llp?.service.bundle
      ? {
          songs,
          hasService,
          run: operation => {
            transferBundle(operation, onProblem).catch(console.error);
          },
        }
      : undefined,
    service: actions.entries,
    onImportText,
    onNewSong,
    onNewHymn,
    onOpenService:
      window.llp === undefined
        ? undefined
        : () => {
            control.close();
            requestServicePicker(
              onWorkspace === undefined ? undefined : () => onWorkspace('prep'),
            );
          },
    clipboard,
    media,
  });
  useMenuShortcuts(entries);
  return (
    <>
      <MenuTrigger label={FILE_MENU} control={control} />
      <MenuWarmup entries={entries} />
      {anchor ? (
        <Menu
          label={FILE_MENU}
          anchor={{kind: 'element', element: anchor}}
          returnTo={control.returnTo}
          onClose={control.close}
          entries={entries}
        />
      ) : null}
      {actions.dialogs}
    </>
  );
}

function EntryMenu({
  label,
  control,
  entries,
}: {
  readonly label: MenuName;
  readonly control: MenuControl;
  readonly entries: () => readonly MenuEntry[];
}): JSX.Element {
  return (
    <>
      <MenuTrigger label={label} control={control} />
      {control.anchor === null ? null : (
        <Menu
          label={label}
          anchor={{kind: 'element', element: control.anchor}}
          returnTo={control.returnTo}
          entries={entries()}
          onClose={control.close}
        />
      )}
    </>
  );
}

/** The 도움말 menu and the dialog its 버전 정보 row opens. */
function HelpMenu({
  control,
  developerMode,
}: {
  readonly control: MenuControl;
  readonly developerMode: boolean;
}): JSX.Element {
  useWindowShortcuts([
    {id: 'app.checkUpdate', run: () => window.llp?.update.check()},
  ]);
  const [about, setAbout] = useState<AppInfo | null>(null);
  const showAbout = (): void => {
    window.llp?.window
      .appInfo()
      .then(setAbout, (error: unknown) =>
        logFailure(window.llp, 'Could not read the app version', error),
      );
  };
  return (
    <>
      <EntryMenu
        label={HELP_MENU}
        control={control}
        entries={() => helpMenuEntries({showAbout, developerMode})}
      />
      {about === null ? null : (
        <AlertDialog
          icon="info"
          title="버전 정보"
          meta={[`${about.name} ${about.version}`]}
          actions={[
            {
              label: '확인',
              primary: true,
              escape: true,
              onSelect: () => setAbout(null),
            },
          ]}
        />
      )}
    </>
  );
}

function OutputMenu({
  warnings,
  onShowWarning,
  control,
}: {
  readonly warnings: readonly WarningScreen[];
  readonly onShowWarning: (screenId: string) => void;
  readonly control: MenuControl;
}): JSX.Element {
  return (
    <>
      <MenuTrigger label={OUTPUT_MENU} control={control} />
      <OutputMenuList
        anchor={control.anchor}
        returnTo={control.returnTo}
        onClose={control.close}
        warnings={warnings}
        onShowWarning={onShowWarning}
      />
    </>
  );
}

function PluginToolsMenu({
  control,
}: {
  readonly control: MenuControl;
}): JSX.Element {
  const {entries} = usePlugins();
  return (
    <EntryMenu
      label={PLUGIN_MENU}
      control={control}
      entries={() =>
        pluginMenuEntries(
          entries,
          key => {
            runPlugin({kind: 'open', key}).catch(() => undefined);
          },
          () => window.llp?.window.openPreferences('plugins'),
        )
      }
    />
  );
}

const noWarnings: readonly WarningScreen[] = [];
function ignoreWarning(): void {
  return undefined;
}

function logProblem(notice: Notice): void {
  console.error('Menu bar action failed:', notice.key);
}

/**
 * A 진행 menu check row that shows one 진행 preference and flips it, while
 * the preferences can be read and changed.
 */
function showPreferenceRow(
  preferences: PreferenceEdits,
  isOn: (show: Preferences['show']) => boolean,
  flip: (show: PreferencesFile['show']) => NonNullable<PreferencesFile['show']>,
): ContinuousRow {
  const read = preferences.preferences;
  return {
    on: read !== null && isOn(read.show),
    reason: read === null ? PREFERENCES_LOADING : preferences.lockedReason,
    busyLabel: read === null ? PREFERENCES_LOADING : undefined,
    toggle: () =>
      preferences.change(stored => ({...stored, show: flip(stored.show)})),
  };
}

/**
 * The 30px menu bar, which doubles as the window title bar. The center shows
 * the name of the open service.
 */
/**
 * Which menu of the bar is open, and how each one opens: by click, by key, by
 * hovering over the bar while another is open, or by ← and → from the open
 * one. Opening 파일 checks the clipboard for 클립보드에서 가져오기. A menu
 * opened by key takes the focus; one opened by hover leaves it.
 *
 * @returns The control of each menu, by its name.
 */
function useOpenMenu(
  outsideFocus: () => Element | null,
  checkClipboard: () => void,
): (name: MenuName) => MenuControl {
  const [active, setActive] = useState<ActiveMenu | null>(null);
  const bar = useMenuBarNavigation<MenuName>(MENU_NAMES);
  const keys: MenuBarKeys = {
    bar,
    leave: () => {
      const place = outsideFocus();
      if (place instanceof HTMLElement) place.focus();
    },
  };
  useMenuBarEntryKeys(bar.focusBar);
  const openName = active?.name;
  const openedByHover = active?.openedByHover;
  useEffect(() => {
    if (openName === undefined || openedByHover !== false) return;
    const menu = [
      ...document.querySelectorAll<HTMLElement>('[role="menu"]'),
    ].find(element => element.getAttribute('aria-label') === openName);
    if (menu !== undefined) focusMenu(menu);
  }, [openName, openedByHover]);
  useEffect(() => {
    if (openName === undefined) return undefined;
    // NOTE(0913vision): A menu leaves ← and → alone when they open or close
    // no submenu, so the bar moves to the neighbor menu and opens it.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        event.defaultPrevented ||
        hasModifier(event) ||
        (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')
      ) {
        return;
      }
      const next = bar.neighbor(openName, event.key === 'ArrowRight' ? 1 : -1);
      const anchor = bar.elementOf(next);
      if (anchor === null) return;
      event.preventDefault();
      if (next === FILE_MENU) checkClipboard();
      setActive({name: next, anchor, openedByHover: false});
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openName, bar, checkClipboard]);
  const outside = outsideFocus();
  const returnTo = outside instanceof HTMLElement ? outside : undefined;
  return name => ({
    keys,
    returnTo,
    anchor: active?.name === name ? active.anchor : null,
    open: anchor => {
      if (name === FILE_MENU) checkClipboard();
      setActive({name, anchor, openedByHover: false});
    },
    toggle: anchor => {
      if (name === FILE_MENU && active?.name !== FILE_MENU) checkClipboard();
      setActive(current =>
        current?.name === name && !current.openedByHover
          ? null
          : {name, anchor, openedByHover: false},
      );
    },
    hover: anchor => {
      if (name === FILE_MENU && active !== null && active.name !== FILE_MENU) {
        checkClipboard();
      }
      setActive(current =>
        current !== null && current.name !== name
          ? {name, anchor, openedByHover: true}
          : current,
      );
    },
    close: () =>
      setActive(current => (current?.name === name ? null : current)),
  });
}

export function MenuBar({
  title,
  warnings = noWarnings,
  onShowWarning = ignoreWarning,
  onProblem = logProblem,
  onImportText,
  onNewSong,
  onNewHymn,
  clipboardAvailable,
  onWorkspace,
  onMedia,
}: {
  readonly title: string;
  /** The screens whose warning still holds, for the 출력 menu. */
  readonly warnings?: readonly WarningScreen[] | undefined;
  readonly onShowWarning?: ((screenId: string) => void) | undefined;
  readonly onProblem?: ((notice: Notice) => void) | undefined;
  /** Mounts P5's file and clipboard entry flow when its host is available. */
  readonly onImportText?: ImportText | undefined;
  readonly onNewSong?: (() => void) | undefined;
  readonly onNewHymn?: (() => void) | undefined;
  readonly clipboardAvailable?: (() => Promise<boolean>) | undefined;
  readonly onWorkspace?: ((workspace: Workspace) => void) | undefined;
  readonly onMedia?: (() => void) | undefined;
}): JSX.Element {
  const outsideFocus = useOutsideFocus();
  const preferences = usePreferenceEdits(onProblem);
  const continuousRow = showPreferenceRow(
    preferences,
    show => show.atLastSlide === 'nextItem',
    show => ({
      ...show,
      atLastSlide: show?.atLastSlide === 'nextItem' ? 'stop' : 'nextItem',
    }),
  );
  const continuousGridRow = showPreferenceRow(
    preferences,
    show => show.continuousGrid,
    show => ({...show, continuousGrid: !show?.continuousGrid}),
  );
  const fullScreen = useFullScreen();
  const {status: clipboard, check: checkClipboard} =
    useClipboardAvailability(clipboardAvailable);
  const controlFor = useOpenMenu(outsideFocus, checkClipboard);
  return (
    <div className={styles.bar} data-window-menu-bar>
      <span className={styles.wordmark}>LoveLight</span>
      <div role="menubar" aria-label="메뉴" className={styles.menus}>
        <FileMenu
          onProblem={onProblem}
          onImportText={onImportText}
          onNewSong={onNewSong}
          onNewHymn={onNewHymn}
          onWorkspace={onWorkspace}
          clipboard={clipboard}
          control={controlFor(FILE_MENU)}
        />
        <EntryMenu
          label={EDIT_MENU}
          control={controlFor(EDIT_MENU)}
          entries={() => editMenuEntries(outsideFocus())}
        />
        <EntryMenu
          label={VIEW_MENU}
          control={controlFor(VIEW_MENU)}
          entries={() =>
            viewMenuEntries({
              onWorkspace,
              onMedia,
              place: outsideFocus() ?? document.body,
              slides: slideSurfaceSwitch(),
              fullScreen: fullScreenRow(fullScreen),
            })
          }
        />
        <EntryMenu
          label={SHOW_MENU}
          control={controlFor(SHOW_MENU)}
          entries={() => showViewMenuEntries(continuousRow, continuousGridRow)}
        />
        <OutputMenu
          warnings={warnings}
          onShowWarning={onShowWarning}
          control={controlFor(OUTPUT_MENU)}
        />
        <PluginToolsMenu control={controlFor(PLUGIN_MENU)} />
        <EntryMenu
          label={WINDOW_MENU}
          control={controlFor(WINDOW_MENU)}
          entries={windowMenuEntries}
        />
        <HelpMenu
          developerMode={developerModeEnabled(preferences.preferences)}
          control={controlFor(HELP_MENU)}
        />
      </div>
      <HistoryButtons />
      <span className={styles.title}>{singleLineName(title)}</span>
      <WindowControls />
    </div>
  );
}
