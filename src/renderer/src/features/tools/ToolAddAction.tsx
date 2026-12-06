import type {JSX} from 'react';
import {PanelAction} from '@renderer/ui/panels/PanelActionSlot';
import {Button} from '@renderer/ui/buttons/Button';
import {IconButton} from '@renderer/ui/buttons/IconButton';

export const TOOL_ADD_DRAFT = import.meta.env.VITE_TOOL_ADD_DRAFT;

export function ToolAddAction({
  label,
  disabled,
  title,
  onClick,
}: {
  readonly label: string;
  readonly disabled?: boolean | undefined;
  readonly title?: string | undefined;
  readonly onClick: () => void;
}): JSX.Element {
  return (
    <PanelAction>
      {TOOL_ADD_DRAFT === 'a' ? (
        <Button
          icon="plus"
          variant="ghost"
          disabled={disabled}
          title={title}
          onClick={onClick}
        >
          {label}
        </Button>
      ) : (
        <IconButton
          icon="plus"
          label={label}
          disabled={disabled}
          title={title}
          onClick={onClick}
        />
      )}
    </PanelAction>
  );
}
