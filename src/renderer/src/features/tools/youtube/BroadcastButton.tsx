import {type JSX} from 'react';
import {Button, type ButtonProps} from '@renderer/ui/buttons/Button';
import {Spinner} from '@renderer/ui/tiles/Spinner';
import styles from './YoutubeTab.module.css';

const COPIED = '복사했습니다';

interface BroadcastButtonProps extends Omit<ButtonProps, 'children' | 'size'> {
  readonly label: string;
  readonly pending?: boolean | undefined;
  readonly copyState?: 'idle' | 'copied' | undefined;
}

export function BroadcastButton({
  label,
  pending,
  copyState,
  disabled,
  ...props
}: BroadcastButtonProps): JSX.Element {
  const shown = copyState === 'copied' ? COPIED : label;
  return (
    <Button
      {...props}
      size="sm"
      className={styles.button}
      disabled={disabled === true || pending === true}
      aria-busy={pending ? true : undefined}
      aria-label={shown}
    >
      <span className={styles.buttonContent} aria-hidden="true">
        <span className={styles.buttonMeasure}>{label}</span>
        {copyState !== undefined ? (
          <span className={styles.buttonMeasure}>{COPIED}</span>
        ) : null}
        {pending ? <Spinner size="sm" /> : <span>{shown}</span>}
      </span>
    </Button>
  );
}
