import type {JSX} from 'react';
import {TextField} from './TextField';
import {useRenameDraft} from './useRenameDraft';
import {type RenameContract} from './renameContract';

/** Edits a name in place with the shared save and cancellation contract. */
export function RenameField({
  name,
  label,
  rename,
  locked = false,
  inline = false,
}: {
  readonly name: string;
  readonly label: string;
  readonly rename: RenameContract;
  readonly inline?: boolean;
  readonly locked?: boolean;
}): JSX.Element {
  const draft = useRenameDraft(
    name,
    inline ? {...rename, cancelBlank: true, ownKeys: true} : rename,
    locked,
  );
  return (
    <TextField
      {...draft.field}
      aria-label={label}
      size={inline ? 'sm' : 'md'}
      block={inline}
      data-inline-rename={inline || undefined}
      autoFocus
      onFocus={event => event.currentTarget.select()}
      onKeyUp={event => {
        if (inline) event.stopPropagation();
      }}
      onContextMenu={event => {
        if (inline) event.stopPropagation();
      }}
      onDoubleClick={event => event.stopPropagation()}
      onMouseDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
    />
  );
}
