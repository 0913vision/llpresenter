import type {JSX} from 'react';
import styles from './ServiceTable.module.css';

/** The column names above the rows of the 예배 순서 table. */
export function ServiceTableHeader(): JSX.Element {
  return (
    <div className={styles.header} aria-hidden="true">
      <span className={styles.headerName}>이름</span>
    </div>
  );
}
