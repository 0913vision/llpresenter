import {type JSX} from 'react';
import {Button} from '@renderer/ui/buttons/Button';
import {Dialog, DialogField} from '@renderer/ui/popups/Dialog';
import type {Notice} from '@renderer/ui/popups/notices';
import {TextField} from '@renderer/ui/fields/TextField';
import {SourceList} from './SourceList';
import {sourceTitle} from './serviceSource';
import {SourceTree} from './SourceTree';
import {useSourceActions} from './useSourceActions';
import {useNewService} from './useNewService';
import {useServiceSwitchGuard} from '../useServiceSwitchGuard';
import {NAME_LIMIT} from '@core/schema/common/primitives';

const DIALOG_HEIGHT = 700;
const NAME_NEEDED = '예배 이름을 입력하십시오.';
const MISSING = '예배를 불러오지 못했습니다.';

/**
 * The 새 예배 dialog: start empty, from a 템플릿, or from a past service. 취소,
 * Esc, and the close button wait while a create is on its way.
 */
export function NewServiceDialog({
  onClose,
  onProblem,
  saveTemplate,
}: {
  readonly onClose: () => void;
  readonly onProblem: (notice: Notice) => void;
  /** 지금 예배를 템플릿으로 저장 under the source list, when given. */
  readonly saveTemplate?:
    | {
        readonly disabled: boolean;
        readonly reason?: string | undefined;
        readonly onSave: () => void;
      }
    | undefined;
}): JSX.Element {
  const state = useNewService({onProblem, onDone: onClose});
  const guard = useServiceSwitchGuard();
  const actions = useSourceActions({onProblem});
  if (!state.ready) return <></>;
  return (
    <>
      <div style={{display: 'contents'}} onKeyDown={actions.onHistoryKey}>
        <Dialog
          title="새 예배"
          size="l"
          height={DIALOG_HEIGHT}
          onCancel={() => {
            if (!state.busy) onClose();
          }}
          primary={{
            label: '만들기',
            onSelect: () => guard.request({kind: 'create'}, state.create),
            disabled: !state.canCreate,
            title: state.name.trim() === '' ? NAME_NEEDED : undefined,
          }}
          aside={
            <SourceList
              templates={state.lists.templates}
              services={state.lists.services}
              selected={state.source}
              onSelect={state.choose}
              withEmpty
              onRetry={state.lists.failed ? state.lists.retry : undefined}
              onDelete={actions.deleteFromKey}
              onRowMenu={(event, row) => {
                state.choose(row.source);
                actions.openMenu(event, row);
              }}
            />
          }
          asideFoot={
            saveTemplate === undefined ? undefined : (
              <Button
                variant="ghost"
                icon="plus"
                disabled={saveTemplate.disabled}
                title={saveTemplate.reason}
                onClick={saveTemplate.onSave}
              >
                지금 예배를 템플릿으로 저장
              </Button>
            )
          }
          bottomBar={
            <>
              <DialogField label="이름">
                <TextField
                  aria-label="이름"
                  value={state.name}
                  maxLength={NAME_LIMIT}
                  onChange={state.setName}
                />
              </DialogField>
            </>
          }
        >
          <SourceTree
            title={sourceTitle(state.document)}
            rows={state.rows}
            selection={state.selection}
            onChange={state.setSelection}
            empty={state.missing ? MISSING : undefined}
          />
        </Dialog>
      </div>
      {guard.dialog}
      {actions.overlays}
    </>
  );
}
