import {NAME_LIMIT} from '@core/schema/common/primitives';
import {nameReason} from '@renderer/ui/fields/nameReason';
import {useState, type JSX} from 'react';
import {RenameDialog} from '@renderer/ui/popups/RenameDialog';
import {DelayedBusyMark} from '@renderer/ui/tiles/BusyMark';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import {TextField} from '@renderer/ui/fields/TextField';
import type {Notice} from '@renderer/ui/popups/notices';
import {isKnownMacroAction} from '@core/schema/tools/macros';
import {draftMacroAction} from '@core/macros';
import {MacroActionDialog} from './MacroActionDialog';
import {MacroDialog} from './MacroDialog';
import {useMacroTargets} from '../actions/useMacroTargets';
import {MacroIconDialog} from './MacroIconDialog';
import {MacroColorPopover} from './MacroColorPopover';
import type {MacroPanelModel} from '../useMacroPanel';
import type {MacroEditor} from '../menu/macroMenuHandlers';

function CollectionDialog({
  locked,
  close,
  save,
}: {
  readonly locked: boolean;
  readonly close: () => void;
  readonly save: (name: string) => void;
}): JSX.Element {
  const [name, setName] = useState('');
  const problem = nameReason(name, NAME_LIMIT);
  return (
    <Dialog
      title="새 모음"
      size="s"
      onCancel={close}
      primary={{
        label: '추가',
        disabled: locked || problem !== undefined,
        title: problem,
        onSelect: () => save(name.trim()),
      }}
    >
      <TextField
        aria-label={'이름'}
        autoFocus
        block
        maxLength={NAME_LIMIT}
        readOnly={locked}
        value={name}
        onChange={setName}
      />
    </Dialog>
  );
}

function ActionDialog({
  editor,
  locked,
  onProblem,
  close,
  save,
}: {
  readonly editor: Extract<MacroEditor, {kind: 'action'}>;
  readonly locked: boolean;
  readonly onProblem: ((notice: Notice) => void) | undefined;
  readonly close: () => void;
  readonly save: (
    action: import('@core/schema/tools/macros').KnownMacroAction,
  ) => void;
}): JSX.Element {
  const targets = useMacroTargets(onProblem);
  const previous =
    editor.index === undefined ? undefined : editor.item.actions[editor.index];
  if (!targets) {
    return (
      <Dialog
        title={'동작 설정'}
        size="s"
        onCancel={close}
        primary={{
          label: '완료',
          disabled: true,
          onSelect: () => undefined,
        }}
      >
        <DelayedBusyMark label="대상을 불러오는 중" />
      </Dialog>
    );
  }
  return (
    <MacroActionDialog
      kind={editor.actionKind}
      choices={targets.choices}
      screens={targets.screens}
      initial={
        editor.initial ??
        (previous && isKnownMacroAction(previous)
          ? draftMacroAction(previous)
          : undefined)
      }
      locked={locked}
      onCancel={close}
      onSave={save}
    />
  );
}

/** Renders the current editor snapshot and delegates all writes to the panel model. */
export function MacroEditors({
  model,
}: {
  readonly model: MacroPanelModel;
}): JSX.Element {
  const {
    editor,
    locked,
    onProblem,
    close,
    saveIcon,
    saveColor,
    saveAction,
    saveNewCollection,
    rename,
    deleting,
    cancelDelete,
    confirmDelete,
    focusGrid,
    saveMacro,
  } = model;
  return (
    <>
      {editor?.kind === 'create-macro' || editor?.kind === 'edit-macro' ? (
        <MacroDialog
          key={editor.item.id}
          item={editor.item}
          mode={editor.kind}
          pendingAction={
            editor.kind === 'create-macro' ? editor.pendingAction : undefined
          }
          locked={locked}
          onProblem={onProblem}
          onCancel={close}
          onSave={saveMacro}
        />
      ) : null}
      {deleting === null ? null : (
        <AlertDialog
          icon="trash"
          title={`‘${deleting.name}’ 매크로를 삭제하시겠습니까?`}
          initialFocus="cancel"
          onCancel={cancelDelete}
          restoreFocus={focusGrid}
          actions={[
            {
              label: '삭제',
              primary: true,
              disabled: locked,
              onSelect: confirmDelete,
            },
          ]}
        />
      )}
      {editor?.kind === 'icon' ? (
        <MacroIconDialog
          value={editor.item.icon}
          locked={locked}
          close={close}
          save={saveIcon}
        />
      ) : null}
      {editor?.kind === 'color' ? (
        <MacroColorPopover
          anchor={editor.anchor}
          value={editor.item.color}
          locked={locked}
          onClose={close}
          onChange={saveColor}
        />
      ) : null}
      {editor?.kind === 'action' ? (
        <ActionDialog
          editor={editor}
          locked={locked}
          onProblem={onProblem}
          close={close}
          save={saveAction}
        />
      ) : null}
      {editor?.kind === 'new-collection' ? (
        <CollectionDialog
          locked={locked}
          close={close}
          save={saveNewCollection}
        />
      ) : null}
      {editor?.kind === 'rename' ? (
        <RenameDialog
          key={editor.item.id}
          name={editor.item.name}
          title="매크로 이름 바꾸기"
          locked={locked}
          rename={{
            maxLength: NAME_LIMIT,
            onClose: close,
            onCommit: rename,
          }}
        />
      ) : null}
    </>
  );
}
