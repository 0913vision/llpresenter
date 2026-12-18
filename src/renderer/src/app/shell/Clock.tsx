import type {JSX} from 'react';
import {useCurrentSecond} from './useCurrentSecond';
import styles from './Clock.module.css';

const formatter = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** The control window's local clock, in either chrome placement. */
export function Clock({
  placement,
}: {
  readonly placement: 'toolbar' | 'compact' | 'bottom';
}): JSX.Element {
  const time = formatter.format(useCurrentSecond());
  return (
    <time className={styles[placement]} dateTime={time} aria-label={time}>
      {time}
    </time>
  );
}
