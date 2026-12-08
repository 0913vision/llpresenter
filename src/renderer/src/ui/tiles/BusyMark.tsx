import {useEffect, useState, type JSX} from 'react';
import {Spinner} from './Spinner';
import styles from './BusyMark.module.css';

export const BUSY_MARK_DELAY = 300;

/** Shows indeterminate work that has already passed the quiet interval. */
export function BusyMark({label}: {readonly label: string}): JSX.Element {
  return (
    <span role="status" className={styles.mark}>
      <Spinner size="sm" />
      {label}
    </span>
  );
}

/** Gives an inline job the same quiet interval as work in the status bar. */
export function DelayedBusyMark({
  label,
}: {
  readonly label: string;
}): JSX.Element | null {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), BUSY_MARK_DELAY);
    return () => clearTimeout(timer);
  }, []);
  return visible ? <BusyMark label={label} /> : null;
}
