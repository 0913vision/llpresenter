import type {FocusEventHandler, JSX} from 'react';
import {useButtonPress} from '../buttons/press';
import {titleTooltip, useTooltip, withTooltipProps} from '../popups/Tooltip';
import styles from './Switch.module.css';

/** A two-state switch that reports the next value when pressed. */
export function Switch({
  id,
  label,
  title,
  checked,
  disabled,
  onChange,
  onBlur: onLeave,
}: {
  readonly id?: string | undefined;
  readonly label?: string | undefined;
  readonly title?: string | undefined;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly onBlur?: FocusEventHandler<HTMLButtonElement> | undefined;
}): JSX.Element {
  const {targetProps, tooltip} = useTooltip(titleTooltip(title));
  const {onBlur, ...press} = useButtonPress<HTMLButtonElement>({
    disabled,
    spaceOnly: true,
    onPress: () => onChange(!checked),
    onBlur: onLeave,
  });
  return (
    <>
      <button
        {...withTooltipProps({onBlur}, targetProps)}
        {...press}
        type="button"
        id={id}
        className={styles.switch}
        role="switch"
        aria-label={label}
        aria-checked={checked}
        aria-disabled={disabled || undefined}
      />
      {tooltip}
    </>
  );
}
