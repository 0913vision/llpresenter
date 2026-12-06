import {useRef, type JSX} from 'react';
import {SelectMenu, type SelectOption} from '@renderer/ui/choices/SelectMenu';
import type {PropertyControlIds} from '@renderer/ui/panels/PropertyRow';
import type {ControlSize} from '@renderer/ui/types';

export function YoutubeDraftSelect<Value extends string>({
  ids,
  label,
  options,
  value,
  disabled,
  size,
  onChange,
  onFinish,
}: {
  readonly ids: PropertyControlIds;
  readonly label: string;
  readonly options: ReadonlyArray<SelectOption<Value>>;
  readonly value: Value;
  readonly disabled: boolean;
  readonly size: ControlSize;
  readonly onChange: (value: Value) => void;
  readonly onFinish: () => void;
}): JSX.Element {
  const open = useRef(false);
  return (
    <SelectMenu
      id={ids.controlId}
      aria-labelledby={ids.labelId}
      menuLabel={label}
      options={options}
      value={value}
      disabled={disabled}
      size={size}
      block
      onChange={onChange}
      onOpen={() => {
        open.current = true;
      }}
      onClose={() => {
        open.current = false;
      }}
      onBlur={() => {
        if (!open.current) onFinish();
      }}
    />
  );
}
