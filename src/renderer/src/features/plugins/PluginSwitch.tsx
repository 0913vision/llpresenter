import type {JSX} from 'react';
import {useButtonPress} from '@renderer/ui/buttons/press';
import {
  titleTooltip,
  useTooltip,
  withTooltipProps,
} from '@renderer/ui/popups/Tooltip';
import styles from './plugins.module.css';

export function PluginSwitch({
  id,
  label,
  title,
  checked,
  disabled,
  onChange,
}: {
  readonly id?: string | undefined;
  readonly label?: string | undefined;
  readonly title?: string | undefined;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onChange: (checked: boolean) => void;
}): JSX.Element {
  const {targetProps, tooltip} = useTooltip(titleTooltip(title));
  const {onBlur, ...press} = useButtonPress<HTMLButtonElement>({
    disabled,
    spaceOnly: true,
    onPress: () => onChange(!checked),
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
