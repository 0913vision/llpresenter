import type {JSX} from 'react';
import {useButtonPress} from '../buttons/press';
import styles from './Switch.module.css';

/** A two-state switch that reports the next value when pressed. */
export function Switch({
  id,
  checked,
  disabled,
  onChange,
}: {
  readonly id: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onChange: (checked: boolean) => void;
}): JSX.Element {
  const press = useButtonPress<HTMLButtonElement>({
    disabled,
    spaceOnly: true,
    onPress: () => onChange(!checked),
  });
  return (
    <button
      {...press}
      type="button"
      id={id}
      className={styles.switch}
      role="switch"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
    />
  );
}
