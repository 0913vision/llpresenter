import type {JSX} from 'react';
import {Icon} from '@renderer/ui/Icon';
import {PropertyControl} from '@renderer/ui/panels/PropertyRow';
import styles from './SlideInspector.module.css';

export function FitWarning({size}: {readonly size: number}): JSX.Element {
  return (
    <PropertyControl>
      <span className={styles.fitWarning}>
        <Icon name="warning" size={16} />
        글이 다 들어가지 않아 {size}로 줄여 그렸습니다.
      </span>
    </PropertyControl>
  );
}
