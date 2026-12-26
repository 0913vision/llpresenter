import {restoreWorkspaceFocus} from '@renderer/platform/restoreWorkspaceFocus';
import type {ReactNode} from 'react';
import type {SongId} from '@core/schema/common/ids';
import {ReadOnlyMark} from '@renderer/features/service/order/ReadOnlyMark';
import {ServiceQuickAdd} from '@renderer/features/service/items/QuickAdd';
import {ServiceOrderHeader} from '@renderer/features/service/order/picker/ServiceOrderHeader';
import {ServiceTableList} from '@renderer/features/service/table/ServiceTableList';
import {ServiceOrderList} from '@renderer/features/service/order/ServiceOrderList';
import type {Notice} from '@renderer/ui/popups/notices';
import {
  logPanelProblem,
  type PanelParts,
} from '../shell/workspace/WorkspacePanel';

/** The title of the 예배 순서 panel, which 진행 and 준비 share. */
export const SERVICE_ORDER = '예배 순서';

/** The 예배 순서 panel as 진행 or 준비 shows it. */
export function serviceOrderParts({
  workspace,
  navigator = false,
  onNavigate,
  onProblem,
  onOpenPrep,
  onShowInLibrary,
  onOpenItem,
  actions,
  table = false,
}: {
  readonly workspace: 'show' | 'prep';
  readonly navigator?: boolean | undefined;
  readonly onNavigate?: ((id: string) => void) | undefined;
  readonly onProblem: ((notice: Notice) => void) | undefined;
  readonly onOpenPrep: ((itemId: string) => void) | undefined;
  readonly onShowInLibrary: ((songId: SongId) => void) | undefined;
  readonly onOpenItem: () => void;
  readonly actions: ReactNode;
  /** The list is the 예배 순서 table of 준비. */
  readonly table?: boolean | undefined;
}): PanelParts {
  return {
    header: (
      <ServiceOrderHeader
        onProblem={onProblem}
        restoreFocus={previousFocus =>
          restoreWorkspaceFocus({tab: workspace, previousFocus})
        }
      />
    ),
    body:
      !table || navigator ? (
        <ServiceOrderList
          workspace={workspace}
          navigator={navigator}
          onNavigate={onNavigate}
          onProblem={onProblem}
          onOpenPrep={onOpenPrep}
          onShowInLibrary={onShowInLibrary}
          onOpenItem={onOpenItem}
        />
      ) : (
        <ServiceTableList
          onNavigate={onNavigate}
          onProblem={onProblem}
          onOpenPrep={onOpenPrep}
          onShowInLibrary={onShowInLibrary}
          onOpenItem={onOpenItem}
        />
      ),
    meta: <ReadOnlyMark />,
    actions: (
      <>
        {workspace === 'prep' ? (
          <ServiceQuickAdd onProblem={onProblem ?? logPanelProblem} />
        ) : null}
        {actions}
      </>
    ),
  };
}
