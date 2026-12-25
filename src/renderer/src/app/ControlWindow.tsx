import type {JSX, ReactNode} from 'react';
import type {SizeClass} from '@core/schema/app/appConfig';
import styles from './App.module.css';
import {useWindowActive} from './useWindowActive';

export function ControlWindow({
  size,
  children,
}: {
  readonly size: SizeClass;
  readonly children: ReactNode;
}): JSX.Element {
  const active = useWindowActive();
  return (
    <div className={styles.app} data-size={size} data-window-active={active}>
      {children}
      {!active && <div aria-hidden="true" className={styles.frame} />}
    </div>
  );
}
