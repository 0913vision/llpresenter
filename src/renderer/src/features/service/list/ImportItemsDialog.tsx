import {use, type JSX} from 'react';
import {
  PrepItemNavigation,
  WorkspaceNavigation,
} from '@renderer/platform/WorkspaceNavigation';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {openItem} from '@renderer/session/show/show';
import type {Notice} from '@renderer/ui/popups/notices';
import {SourceList} from './SourceList';
import {sourceTitle} from './serviceSource';
import {SourceTree} from './SourceTree';
import {useSourceActions} from './useSourceActions';
import {useImportItems} from './useImportItems';

const DIALOG_HEIGHT = 700;
const MISSING = '예배를 불러올 수 없습니다.';
const NO_SOURCES = '가져올 템플릿이나 예배가 없습니다.';

/**
 * The 다른 예배에서 가져오기 dialog: copy items to the end of the open service.
 * 취소, Esc, and the close button wait while an import is on its way.
 */
export function ImportItemsDialog({
  onClose,
  onProblem,
}: {
  readonly onClose: () => void;
  readonly onProblem: (notice: Notice) => void;
}): JSX.Element {
  const navigate = use(WorkspaceNavigation);
  const openPrepItem = use(PrepItemNavigation);
  const state = useImportItems({
    onProblem,
    onDone: itemId => {
      if (itemId !== undefined && openPrepItem !== undefined) {
        openPrepItem(itemId);
      } else {
        if (itemId !== undefined) openItem(itemId);
        navigate?.('prep');
      }
      onClose();
    },
  });
  const empty = state.missing
    ? MISSING
    : state.lists.ready && state.source === null
      ? NO_SOURCES
      : undefined;
  const actions = useSourceActions({onProblem});
  if (!state.ready) return <></>;
  return (
    <>
      <Dialog
        title="다른 예배에서 가져오기"
        size="l"
        height={DIALOG_HEIGHT}
        onCancel={() => {
          if (!state.busy) onClose();
        }}
        primary={{
          label: '가져오기',
          onSelect: state.importItems,
          disabled: !state.canImport,
          title: state.reason,
        }}
        aside={
          <SourceList
            renameFor={actions.renameFor}
            templates={state.templates}
            services={state.services}
            selected={state.source}
            onSelect={state.choose}
            withEmpty={false}
            onRetry={state.lists.failed ? state.lists.retry : undefined}
            onHistoryKey={actions.onHistoryKey}
            onRowMenu={(event, row) => {
              state.choose(row.source);
              actions.openMenu(event, row);
            }}
          />
        }
      >
        <SourceTree
          title={sourceTitle(state.document)}
          rows={state.rows}
          selection={state.selection}
          onChange={state.setSelection}
          empty={empty}
        />
      </Dialog>
      {actions.overlays}
    </>
  );
}
