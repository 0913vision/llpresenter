import {useState, type JSX} from 'react';
import {useFolderPath} from './folderPath';
import {NumberField} from '@renderer/ui/fields/NumberField';
import {Button} from '@renderer/ui/buttons/Button';
import {
  PropertyCheckRow,
  PropertyRow,
  PropertyValue,
  type PropertyValueProps,
} from '@renderer/ui/panels/PropertyRow';
import styles from './PreferenceRows.module.css';
import {TextField} from '@renderer/ui/fields/TextField';
import {SelectMenu, type SelectOption} from '@renderer/ui/choices/SelectMenu';
import {
  SegmentedControl,
  type SegmentOption,
} from '@renderer/ui/choices/SegmentedControl';

interface RowProps {
  readonly label: string;
  /** Why the row can't change, or when a change takes effect. */
  readonly title?: string | undefined;
  readonly disabled?: boolean | undefined;
}

/** A row with a checkbox that saves at once. */
export function CheckboxRow({
  label,
  title,
  disabled,
  checked,
  onChange,
}: RowProps & {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}): JSX.Element {
  return (
    <PropertyCheckRow
      label={label}
      checked={checked}
      disabled={disabled}
      title={title}
      onChange={onChange}
    />
  );
}

/** A row with a segmented choice that saves at once. */
export function SegmentedRow<T extends string>({
  label,
  title,
  disabled,
  options,
  value,
  onChange,
}: RowProps & {
  readonly options: ReadonlyArray<SegmentOption<T>>;
  readonly value: T;
  readonly onChange: (value: T) => void;
}): JSX.Element {
  return (
    <PropertyRow label={label}>
      {({controlId, labelId}) => (
        <SegmentedControl
          id={controlId}
          labelledBy={labelId}
          disabled={disabled}
          title={title}
          options={options}
          value={value}
          onChange={onChange}
        />
      )}
    </PropertyRow>
  );
}

/** A row with a select that saves at once. */
export function SelectRow<T extends string>({
  label,
  title,
  disabled,
  options,
  value,
  onChange,
}: RowProps & {
  readonly options: ReadonlyArray<SelectOption<T>>;
  readonly value: T;
  readonly onChange: (value: T) => void;
}): JSX.Element {
  return (
    <PropertyRow label={label}>
      {({controlId}) => (
        <SelectMenu
          id={controlId}
          block
          menuLabel={label}
          disabled={disabled}
          title={title}
          options={options}
          value={value}
          onChange={onChange}
        />
      )}
    </PropertyRow>
  );
}

/** A row with a number field that saves when its value is committed. */
export function CountRow({
  label,
  title,
  disabled,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: RowProps & {
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step?: number | undefined;
  readonly unit: string;
  readonly onChange: (value: number) => void;
}): JSX.Element {
  return (
    <PropertyRow label={label}>
      {({controlId}) => (
        <NumberField
          id={controlId}
          value={value}
          min={min}
          max={max}
          step={step}
          unit={unit}
          updateOn="commit"
          readOnly={disabled}
          title={title}
          onChange={onChange}
        />
      )}
    </PropertyRow>
  );
}

/** Changes nothing, for a row that can't change. */
function noChange(): void {
  // NOTE(0913vision): The row is read-only; its control still needs a handler.
}

/** A read-only folder path with a folder icon and 바꾸기. */
export function PathRow({
  label,
  title,
  disabled,
  path,
  onChange,
}: RowProps & {
  readonly path: string;
  readonly onChange: () => void;
}): JSX.Element {
  const {ref, fitted} = useFolderPath(path);
  const [focused, setFocused] = useState(false);
  return (
    <PropertyRow label={label}>
      {({controlId}) => (
        <>
          <TextField
            id={controlId}
            block
            readOnly
            icon="folder"
            ref={ref}
            className={styles.path}
            value={focused ? path : fitted}
            title={path}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={noChange}
          />
          <Button
            size="md"
            disabled={disabled}
            title={title}
            onClick={onChange}
          >
            바꾸기…
          </Button>
        </>
      )}
    </PropertyRow>
  );
}

/** A read-only value with a button at its end, such as 마지막 백업. */
export function ValueActionRow({
  label,
  value,
  action,
  disabled,
  title,
  onAction,
}: RowProps & {
  readonly value: PropertyValueProps['value'];
  readonly action: string;
  readonly onAction: () => void;
}): JSX.Element {
  return (
    <PropertyValue
      label={label}
      value={value}
      action={
        <Button
          className={styles.valueAction}
          size="md"
          disabled={disabled}
          title={title}
          onClick={onAction}
        >
          {action}
        </Button>
      }
    />
  );
}

/**
 * A row with only an action: the button starts the control column, and the
 * result of the action, such as 복사했습니다, follows it.
 */
export function ActionRow({
  label,
  action,
  result,
  disabled,
  title,
  onAction,
}: RowProps & {
  readonly action: string;
  readonly result?: string | undefined;
  readonly onAction: () => void;
}): JSX.Element {
  return (
    <PropertyRow label={label}>
      {() => (
        <>
          <Button
            size="md"
            disabled={disabled}
            title={title}
            onClick={onAction}
          >
            {action}
          </Button>
          {result === undefined || result === '' ? null : (
            <span role="status" className={styles.result}>
              {result}
            </span>
          )}
        </>
      )}
    </PropertyRow>
  );
}
