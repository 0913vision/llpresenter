import type {JSX} from 'react';
import {hasSlideLook} from '@core/slides';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {Button} from '@renderer/ui/buttons/Button';
import {PropertyControl} from '@renderer/ui/panels/PropertyRow';
import {resetChosenLooks, type ChosenSlides} from './changeSelected';
import styles from './SlideInspector.module.css';

/** Resets the selected slides together, including objects outside the current view. */
export function ResetSlideLook({deck, chosen}: ChosenSlides): JSX.Element {
  const reason = deck.readOnly
    ? NEWER_FILE_REASON
    : chosen.some(hasSlideLook)
      ? undefined
      : '선택한 슬라이드에 변경한 글상자나 개체가 없습니다.';
  return (
    <PropertyControl>
      <Button
        className={styles.applyToAll}
        disabled={reason !== undefined}
        title={reason}
        onClick={() => resetChosenLooks({deck, chosen})}
      >
        슬라이드 전체를 테마대로
      </Button>
    </PropertyControl>
  );
}
