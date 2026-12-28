import type {JSX} from 'react';
import {Icon} from '../Icon';
import {useTooltip} from '../popups/Tooltip';
import styles from './ListRow.module.css';

const WARN_ICON_SIZE = 14;

export function WarningMark({reason}: {readonly reason: string}): JSX.Element {
  const {targetProps, tooltip} = useTooltip({text: reason});
  return (
    <span
      {...targetProps}
      className={styles.warn}
      aria-label={reason}
      role="img"
    >
      <Icon name="warning" size={WARN_ICON_SIZE} />
      {tooltip}
    </span>
  );
}
