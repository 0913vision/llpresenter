import type {JSX} from 'react';
import styles from './VerseResults.module.css';

export function ResultHeading({
  label,
  count,
}: {
  readonly label: string;
  readonly count: number;
}): JSX.Element {
  return (
    <div className={styles.heading}>
      {label} {count}
    </div>
  );
}
