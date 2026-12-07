import type {JSX, ReactNode} from 'react';
import {classNames} from '../classNames';
import {useTooltip} from '../popups/Tooltip';
import styles from './TitleWithSuffix.module.css';

export interface TitleSuffix {
  readonly text: string;
  readonly tooltip: string;
}

/** Keeps the suffix visible as the title runs out of space. */
export function TitleWithSuffix({
  children,
  suffix,
  className,
  id,
}: {
  readonly children: ReactNode;
  readonly suffix: TitleSuffix | undefined;
  readonly className?: string | undefined;
  readonly id?: string | undefined;
}): JSX.Element {
  if (suffix === undefined) return <>{children}</>;
  return (
    <span id={id} className={classNames(styles.line, className)}>
      {children} <Suffix {...suffix} />
    </span>
  );
}

function Suffix({text, tooltip}: TitleSuffix): JSX.Element {
  const tip = useTooltip({text: tooltip});
  return (
    <span {...tip.targetProps} className={styles.suffix}>
      {text}
      {tip.tooltip}
    </span>
  );
}
