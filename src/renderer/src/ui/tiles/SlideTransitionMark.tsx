import type {JSX} from 'react';
import type {SlideTransition} from '@core/schema/slides/slideTransition';
import styles from './SlideTransitionMark.module.css';

const storedDraft = localStorage.getItem('llpTransitionMarkDraft');
export const transitionMarkDraft =
  storedDraft === 'a' || storedDraft === 'b' || storedDraft === 'c'
    ? storedDraft
    : undefined;
const draft = transitionMarkDraft;

/** A corner mark for a slide with a visible transition effect. */
export function SlideTransitionMark({
  transition,
  place = 'picture',
}: {
  readonly transition: SlideTransition | undefined;
  readonly place?: 'picture' | 'band';
}): JSX.Element | null {
  const band = draft === 'a' || draft === 'b';
  if (
    transition === undefined ||
    transition.kind === 'none' ||
    (place === 'band') !== band
  ) {
    return null;
  }
  return (
    <span
      className={
        place === 'picture'
          ? draft === 'c'
            ? styles.refined
            : styles.mark
          : draft === 'b'
            ? styles.badge
            : styles.glyph
      }
      role="img"
      aria-label="개별 전환 설정"
      title="개별 전환 설정"
    >
      {place === 'band' ? (
        <svg
          className={styles.star}
          viewBox="0 0 16 16"
          fill="currentColor"
          aria-hidden="true"
        >
          <path d="M8 1.2 10.1 5.5 14.8 6.2 11.4 9.5 12.2 14.2 8 12 3.8 14.2 4.6 9.5 1.2 6.2 5.9 5.5Z" />
        </svg>
      ) : null}
    </span>
  );
}
