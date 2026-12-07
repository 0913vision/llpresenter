import type {JSX} from 'react';
import type {ThumbnailFitColumns} from '@core/schema/app/thumbnailFit';
import {ThumbnailFitMenu} from './ThumbnailFitMenu';
import {classNames} from '../classNames';
import {NumberField} from '../fields/NumberField';
import {Slider} from './Slider';
import {
  clampThumbnailScale,
  commitThumbnailScale,
  MAX_THUMBNAIL_SCALE_PERCENT,
  MIN_THUMBNAIL_SCALE_PERCENT,
  THUMBNAIL_SCALE_SHIFT_STEP,
  THUMBNAIL_SCALE_STEP,
} from './thumbnailSize';
import type {ListWorkspace} from '../lists/workspace';
import styles from './ThumbnailSizeControl.module.css';

export interface ThumbnailSizeControlProps {
  readonly value: number;
  readonly fit?:
    | {
        readonly columns: ThumbnailFitColumns | null;
        readonly percent: number | undefined;
        readonly disabled?: boolean | undefined;
        readonly onSelect: (columns: ThumbnailFitColumns) => void;
      }
    | undefined;
  /** Live percentage in whole steps. */
  readonly onChange: (value: number) => void;
  /** Whole percentage after pointer release, a key, Enter, or field blur. */
  readonly onCommit?: ((value: number) => void) | undefined;
  readonly workspace?: ListWorkspace | undefined;
  readonly compact?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
}

/**
 * Continuous slide-size slider and synchronized percentage field from spec-13.
 * The caller starts at DEFAULT_THUMBNAIL_SCALE_PERCENT and owns persistence.
 */
export function ThumbnailSizeControl({
  value,
  onChange,
  onCommit,
  fit,
  workspace = 'prep',
  compact = false,
  disabled = false,
  className,
}: ThumbnailSizeControlProps): JSX.Element {
  const percentage = clampThumbnailScale(fit?.percent ?? value);
  const fieldPercent = fit?.percent ?? commitThumbnailScale(percentage);
  const finishDrag = (next: number): void => {
    const committed = commitThumbnailScale(next);
    if (fit?.columns != null && committed === percentage) return;
    if (committed !== next) onChange(committed);
    onCommit?.(committed);
  };
  const commitField = (next: number): void => {
    const committed = commitThumbnailScale(next);
    if (committed !== percentage) onChange(committed);
    onCommit?.(committed);
  };
  return (
    <span
      role="group"
      aria-label="슬라이드 크기"
      className={classNames(styles.control, className)}
    >
      <Slider
        label="슬라이드 크기"
        workspace={workspace}
        icon="grid"
        min={MIN_THUMBNAIL_SCALE_PERCENT}
        max={MAX_THUMBNAIL_SCALE_PERCENT}
        step={THUMBNAIL_SCALE_STEP}
        shiftStep={THUMBNAIL_SCALE_SHIFT_STEP}
        value={percentage}
        valueText={`${fieldPercent}%`}
        onChange={onChange}
        onCommit={finishDrag}
        width={compact ? 'compact' : 'regular'}
        className={fit === undefined ? undefined : styles.fitSlider}
        disabled={disabled}
      />
      <NumberField
        aria-label="슬라이드 크기 백분율"
        min={MIN_THUMBNAIL_SCALE_PERCENT}
        max={MAX_THUMBNAIL_SCALE_PERCENT}
        step={THUMBNAIL_SCALE_STEP}
        updateOn="commit"
        value={fieldPercent}
        reportUnchangedCommit={fit !== undefined}
        suffix="%"
        onChange={commitField}
        disabled={disabled}
        className={styles.field}
      />
      {fit === undefined ? null : (
        <ThumbnailFitMenu
          columns={fit.columns}
          onSelect={fit.onSelect}
          workspace={workspace}
          disabled={disabled || fit.disabled === true}
        />
      )}
    </span>
  );
}
