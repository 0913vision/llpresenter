import type {JSX} from 'react';
import type {SlideTransition} from '@core/schema/slides/slideTransition';
import styles from './SlideTransitionMark.module.css';

export function SlideTransitionMark({
  transition,
}: {
  readonly transition: SlideTransition | undefined;
}): JSX.Element | null {
  return transition === undefined || transition.kind === 'none' ? null : (
    <span
      className={styles.badge}
      role="img"
      aria-label="개별 전환 설정"
      title="개별 전환 설정"
    >
      <svg
        className={styles.star}
        viewBox="0 0 16 16"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M8 1.2 10.1 5.5 14.8 6.2 11.4 9.5 12.2 14.2 8 12 3.8 14.2 4.6 9.5 1.2 6.2 5.9 5.5Z" />
      </svg>
    </span>
  );
}
