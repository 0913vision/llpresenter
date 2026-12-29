import type {JSX} from 'react';
import {Dialog} from './Dialog';
import {TextField} from '../fields/TextField';
import {useRenameDraft} from '../fields/useRenameDraft';
import {type RenameContract} from '../fields/renameContract';

/** Presents the shared rename lifecycle with feature-owned validation and saving. */
export function RenameDialog({
  name,
  title,
  label = '이름',
  primaryLabel = '확인',
  locked = false,
  rename,
  subtitle,
}: {
  readonly name: string;
  readonly title: string;
  readonly label?: string;
  readonly primaryLabel?: '확인' | '저장';
  readonly locked?: boolean;
  readonly subtitle?: string;
  readonly rename: RenameContract;
}): JSX.Element {
  const draft = useRenameDraft(name, rename, locked);
  return (
    <Dialog
      title={title}
      size="s"
      subtitle={subtitle === undefined ? undefined : {text: subtitle}}
      onCancel={draft.cancel}
      primary={{
        label: primaryLabel,
        disabled: draft.busy || !draft.valid,
        title: draft.problem,
        onSelect: () => draft.commit(),
      }}
    >
      <TextField
        {...draft.field}
        aria-label={label}
        block
        onFocus={event => event.currentTarget.select()}
      />
    </Dialog>
  );
}
