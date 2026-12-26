import type {JSX, ReactNode} from 'react';
import type {SizeClass} from '@core/schema/app/appConfig';
import styles from './App.module.css';
import {InactiveDimOverlay} from './InactiveDimOverlay';
import {useWindowActive} from './useWindowActive';

export function ControlWindow({
  size,
  children,
}: {
  readonly size: SizeClass;
  readonly children: ReactNode;
}): JSX.Element {
  const active = useWindowActive();
  const draft = localStorage.getItem('llpInactiveDraft');
  return (
    <div
      className={styles.app}
      data-size={size}
      data-window-active={active}
      data-inactive-draft={draft}
    >
      {children}
      {!active && draft !== 'x' && draft !== 'y' && (
        <div aria-hidden="true" className={styles.frame} />
      )}
      {draft === 'y' && <InactiveDimOverlay visible={!active} />}
    </div>
  );
}
