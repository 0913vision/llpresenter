import type {JSX} from 'react';
import {Button} from '@renderer/ui/buttons/Button';
import styles from './ToolAddFooter.module.css';

/** The add action at the bottom of a show tool's panel. */
export function ToolAddFooter({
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
    <footer className={styles.footer}>
      <Button
        icon="plus"
        variant="ghost"
        disabled={disabled}
        title={title}
        onClick={onClick}
      >
        {label}
      </Button>
    </footer>
  );
}
