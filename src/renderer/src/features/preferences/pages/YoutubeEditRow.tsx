import type {JSX, ReactNode} from 'react';
import {
  PropertyRow,
  type PropertyRowProps,
} from '@renderer/ui/panels/PropertyRow';
import styles from './YoutubePage.module.css';

export function YoutubeEditRow({
  children,
  changed,
  placement,
  ...row
}: PropertyRowProps & {
  readonly changed: boolean;
  readonly placement?: 'tools' | undefined;
}): JSX.Element {
  return (
    <PropertyRow {...row}>
      {ids => (
        <div className={styles.editField} data-placement={placement}>
          {children(ids)}
          {changed ? <YoutubeChanged /> : null}
        </div>
      )}
    </PropertyRow>
  );
}

export function YoutubeChanged(): JSX.Element {
  return <span className={styles.changed}>변경됨</span>;
}

export function YoutubeSaveRow({
  children,
  placement,
}: {
  readonly children: ReactNode;
  readonly placement?: 'tools' | undefined;
}): JSX.Element {
  return (
    <div className={styles.saveRow} data-placement={placement}>
      {children}
    </div>
  );
}
