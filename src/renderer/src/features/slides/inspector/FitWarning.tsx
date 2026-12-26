import type {JSX} from 'react';
import {Icon} from '@renderer/ui/Icon';
import {PropertyControl, PropertyGroup} from '@renderer/ui/panels/PropertyRow';
import {useSlideBoxSelection} from '../large/slideBoxSelection';
import {fitMessage} from '../large/textFit';
import styles from './SlideInspector.module.css';

export function FitWarning({
  deckId,
  slideId,
  name,
}: {
  readonly deckId: string;
  readonly slideId: string | undefined;
  readonly name?: string;
}): JSX.Element | null {
  const fit = useSlideBoxSelection(state => state.fit);
  if (
    fit?.deckId !== deckId ||
    fit.slideId !== slideId ||
    (name !== undefined && fit.name !== name)
  ) {
    return null;
  }
  const line = (
    <PropertyControl>
      <span className={styles.fitWarning}>
        <Icon name="warning" size={16} />
        {fitMessage(fit.size)}
      </span>
    </PropertyControl>
  );
  return name === undefined ? (
    <PropertyGroup title={fit.name}>{line}</PropertyGroup>
  ) : (
    line
  );
}
