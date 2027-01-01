import {useSyncExternalStore, type Ref} from 'react';
import {PropertyGroup, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {editorTask} from '@renderer/platform/editorTask';
import type {LabelColumns} from '@core/schema/services/labels';
import {LabelManager, type LabelManagerHandle} from './LabelManager';
import type {LabelCatalog} from './labelCatalog';

/** 이름표: the same catalog editor as 이름표 관리. */
export function LabelsPage({
  store,
  managerRef,
}: {
  readonly store: LabelCatalog | undefined;
  readonly managerRef?: Ref<LabelManagerHandle> | undefined;
}) {
  return store === undefined ? null : (
    <LabelPreferences store={store} managerRef={managerRef} />
  );
}

function LabelPreferences({
  store,
  managerRef,
}: {
  readonly store: LabelCatalog;
  readonly managerRef?: Ref<LabelManagerHandle> | undefined;
}) {
  const {labels, busy} = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
  );
  const options: ReadonlyArray<{value: LabelColumns; label: string}> = [
    {value: 'auto', label: '자동'},
    {value: '1', label: '1'},
    {value: '2', label: '2'},
    {value: '3', label: '3'},
  ];
  return (
    <>
      <PropertyGroup>
        <PropertyRow label="목록 열">
          {({controlId}) => (
            <SelectMenu
              id={controlId}
              aria-label="목록 열"
              value={labels?.value.menuColumns ?? 'auto'}
              options={options}
              disabled={busy || labels?.access !== 'editable'}
              onChange={value => editorTask(store.updateMenuColumns(value))}
            />
          )}
        </PropertyRow>
      </PropertyGroup>
      <LabelManager ref={managerRef} store={store} placement="page" />
    </>
  );
}
