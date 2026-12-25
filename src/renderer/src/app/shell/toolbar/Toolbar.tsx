import type {JSX} from 'react';
import type {SongId} from '@core/schema/common/ids';
import {sendLive, useOutputs} from '@renderer/session/live';
import {OutputToggle} from '@renderer/ui/buttons/OutputToggle';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {ToolbarTabs, type ToolbarTab} from '@renderer/ui/buttons/ToolbarTabs';
import {useScreenSummaries} from '@renderer/platform/screens/ScreenSummaries';
import {OutputOverflow} from './OutputOverflow';
import {ToolbarSearch} from './ToolbarSearch';
import type {Notice} from '@renderer/ui/popups/notices';
import styles from './Toolbar.module.css';
import {Clock} from '../Clock';

import type {WorkspaceTab} from '@renderer/app/useWorkspaceTabs';
import type {SizeClass} from '@core/schema/app/appConfig';

const workspaceTabs: ReadonlyArray<ToolbarTab<WorkspaceTab>> = [
  {value: 'show', icon: 'slides', label: '진행', command: 'workspace.show'},
  {value: 'prep', icon: 'edit', label: '준비', command: 'workspace.prep'},
  {
    value: 'library',
    icon: 'song',
    label: '라이브러리',
    command: 'workspace.library',
  },
  {
    value: 'screens',
    icon: 'layers',
    label: '테마',
    command: 'workspace.themes',
  },
];

const INLINE_OUTPUT_LIMIT = 3;

const backLabels: Readonly<Record<WorkspaceTab, string>> = {
  show: '진행으로 돌아가기',
  prep: '예배 순서로 돌아가기',
  library: '라이브러리로 돌아가기',
  screens: '테마로 돌아가기',
};

export interface ToolbarProps {
  readonly sizeClass: SizeClass;
  readonly showClock?: boolean;
  readonly workspace: WorkspaceTab;
  readonly onWorkspace: (workspace: WorkspaceTab) => void;
  readonly backTarget?: WorkspaceTab | null | undefined;
  readonly onBack?: (() => void) | undefined;
  readonly onProblem?: ((notice: Notice) => void) | undefined;
  readonly onOpenPrepSong?: ((songId: SongId) => void) | undefined;
  readonly focusSearch?: boolean | undefined;
  readonly onSearchFocused?: (() => void) | undefined;
}

function OutputToggles({compact}: {readonly compact: boolean}): JSX.Element {
  const outputs = useOutputs();
  const screens = useScreenSummaries();
  const overflow = screens.slice(INLINE_OUTPUT_LIMIT);
  return (
    <div
      role="group"
      aria-label="화면 출력"
      className={`${styles.group} ${styles.outputs}`}
    >
      {screens.slice(0, INLINE_OUTPUT_LIMIT).map(screen => {
        const on = outputs[screen.id] === true;
        return (
          <OutputToggle
            className={styles.output}
            key={screen.id}
            icon={screen.icon}
            label={screen.toolbarLabel}
            screenName={screen.statusLabel}
            target={screen.target}
            state={on ? 'live' : 'off'}
            compact={compact}
            onToggle={() =>
              sendLive({type: 'output.toggle', screenId: screen.id})
            }
          />
        );
      })}
      {overflow.length > 0 ? (
        <OutputOverflow
          screens={overflow}
          outputs={outputs}
          compact={compact}
        />
      ) : null}
    </div>
  );
}

/** The toolbar: workspace tabs, search, the theme picker, and output toggles. */
export function Toolbar({
  sizeClass,
  showClock = true,
  workspace,
  onWorkspace,
  backTarget = null,
  onBack,
  onProblem,
  onOpenPrepSong,
  focusSearch,
  onSearchFocused,
}: ToolbarProps): JSX.Element {
  const compact = sizeClass === 'narrow';
  /** 라이브러리 is 준비 with a song open; search there works as in 준비. */
  const frame = workspace === 'library' ? 'prep' : workspace;
  const barClass = compact ? `${styles.bar} ${styles.barCompact}` : styles.bar;

  return (
    <header className={barClass} data-workspace-toolbar>
      <IconButton
        data-preserve-click-focus
        icon="arrow-left"
        label={backTarget === null ? '뒤로 가기' : backLabels[backTarget]}
        shortcut="Alt+←"
        size="md"
        disabled={backTarget === null}
        onMouseDown={event => {
          if (event.button === 0) event.preventDefault();
        }}
        onClick={onBack}
        aria-keyshortcuts="Alt+ArrowLeft"
      />
      <ToolbarTabs
        tabs={workspaceTabs}
        value={workspace}
        onChange={onWorkspace}
        label="화면 전환"
        compact={compact}
        className={styles.group}
        keepPointerFocus
      />
      <ToolbarSearch
        focusSearch={focusSearch}
        onSearchFocused={onSearchFocused}
        key={frame}
        tab={workspace}
        addsToOrder={frame === 'prep'}
        enabled={
          frame === 'show' || (frame === 'prep' && onOpenPrepSong !== undefined)
        }
        onOpenPrepSong={frame === 'prep' ? onOpenPrepSong : undefined}
        onProblem={onProblem}
      />
      {showClock ? <Clock placement={compact ? 'compact' : 'toolbar'} /> : null}
      <span className={styles.divider} />
      <OutputToggles compact={compact} />
    </header>
  );
}
