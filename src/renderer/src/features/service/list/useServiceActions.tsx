import {serviceActionLabels} from './serviceActionLabels';
import {backupAction} from '@renderer/platform/backupAction';
import {NOT_IN_THIS_WINDOW} from '@renderer/platform/problemReasons';
import {useCallback, useState, type ReactNode} from 'react';
import {menuAvailability, type MenuItem} from '@renderer/ui/menus/menuModel';
import type {Notice} from '@renderer/ui/popups/notices';
import {VersionsDialog} from './VersionsDialog';
import {ImportItemsDialog} from './ImportItemsDialog';
import {NewServiceDialog} from './NewServiceDialog';
import {TemplateSaveDialogs} from './TemplateSaveDialogs';
import {useSaveTemplate} from './useSaveTemplate';
import {useShow} from '@renderer/session/show/showStore';

type ServiceDialog = 'new' | 'import' | 'versions';
/**
 * The menu rows of the service picker that start 새 예배, importing items, and
 * saving a template.
 */
export type ServiceActionEntries = Readonly<
  Record<'versions' | 'newService' | 'importItems' | 'saveTemplate', MenuItem>
>;

const NO_SERVICE = '열린 예배가 없습니다.';

/**
 * The service commands at the end of the service picker, and the dialog the
 * chosen one opens. `onOpen` runs first, such as closing the picker.
 */
export function useServiceActions({
  onProblem,
  onOpen,
}: {
  readonly onProblem: (notice: Notice) => void;
  readonly onOpen: () => void;
}): {readonly entries: ServiceActionEntries; readonly dialogs: ReactNode} {
  const [dialog, setDialog] = useState<ServiceDialog | null>(null);
  const hasService = useShow(view => view.serviceId !== null);
  const saver = useSaveTemplate({onProblem});
  const open = (next: ServiceDialog): void => {
    onOpen();
    setDialog(next);
  };
  const close = useCallback(() => setDialog(null), []);
  const entries: ServiceActionEntries = {
    newService: {
      kind: 'item',
      id: 'new-service',
      label: serviceActionLabels.newService,
      icon: 'plus',
      onSelect: () => open('new'),
    },
    versions: {
      kind: 'item',
      id: 'service-versions',
      label: backupAction.label,
      ...menuAvailability(
        !hasService
          ? '열린 예배가 없습니다.'
          : window.llp === undefined
            ? NOT_IN_THIS_WINDOW
            : undefined,
      ),
      onSelect: () => open('versions'),
    },
    importItems: {
      kind: 'item',
      id: 'import-items',
      label: serviceActionLabels.importItems,
      icon: 'download',
      ...menuAvailability(hasService ? undefined : NO_SERVICE),
      onSelect: () => open('import'),
    },
    saveTemplate: {
      kind: 'item',
      id: 'save-template',
      label: serviceActionLabels.saveTemplate,
      icon: 'frame',
      ...menuAvailability(
        !hasService
          ? NO_SERVICE
          : window.llp === undefined
            ? NOT_IN_THIS_WINDOW
            : !saver.canSave
              ? '템플릿 저장 진행 중'
              : undefined,
      ),
      onSelect: () => {
        onOpen();
        saver.save();
      },
    },
  };
  const dialogs = (
    <>
      {dialog === 'new' ? (
        <NewServiceDialog
          onClose={close}
          onProblem={onProblem}
          saveTemplate={{
            disabled: !saver.canSave,
            reason: hasService ? undefined : NO_SERVICE,
            onSave: saver.save,
          }}
        />
      ) : dialog === 'import' ? (
        <ImportItemsDialog onClose={close} onProblem={onProblem} />
      ) : null}
      {dialog === 'versions' ? (
        <VersionsDialog onClose={close} onProblem={onProblem} />
      ) : null}
      <TemplateSaveDialogs saver={saver} />
    </>
  );
  return {entries, dialogs};
}
