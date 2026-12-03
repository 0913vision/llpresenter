import {useState, type JSX} from 'react';
import type {PlacedOverlay} from '@core/schema/services/itemOverlays';
import {overlayRangesOverlap} from '@core/overlays';
import {editorTask} from '@renderer/platform/editorTask';
import {NumberField} from '@renderer/ui/fields/NumberField';
import {PropertyRow} from '@renderer/ui/panels/PropertyRow';
import type {OverlayEditing} from './overlayEditing';
import styles from './ItemOverlays.module.css';
/**
 * The 슬라이드 fields that set the first and last slide an overlay covers; `reason`
 * disables them.
 */
export function ItemOverlayRange({
  overlay,
  rows,
  change,
  count,
  reason,
}: {
  readonly overlay: PlacedOverlay;
  readonly rows: readonly PlacedOverlay[];
  readonly change: OverlayEditing['change'];
  readonly count: number;
  readonly reason: string | undefined;
}): JSX.Element {
  const [rangeReason, setRangeReason] = useState<string>();
  const [rangeDraft, setRangeDraft] = useState<{
    readonly from: number;
    readonly to: number;
  } | null>(null);
  const range = (patch: {
    readonly from?: number;
    readonly to?: number;
  }): void => {
    const next = {...overlay, ...rangeDraft, ...patch};
    setRangeDraft({from: next.from, to: next.to});
    const failure =
      next.from > next.to
        ? '끝을 시작과 같은 슬라이드나 그 뒤로 옮기십시오.'
        : overlayRangesOverlap(
              rows.map(row => (row.id === overlay.id ? next : row)),
            )
          ? '다른 오버레이와 겹칩니다. 겹치지 않는 범위를 지정하십시오.'
          : undefined;
    setRangeReason(failure);
    if (failure === undefined) {
      editorTask(
        change(current =>
          current.map(row =>
            row.id === overlay.id
              ? {...row, from: next.from, to: next.to}
              : row,
          ),
        ).then(saved => {
          if (saved) {
            setRangeDraft(current =>
              current?.from === next.from && current.to === next.to
                ? null
                : current,
            );
          }
        }),
      );
    }
  };
  return (
    <PropertyRow label="슬라이드">
      {() => (
        <div className={`${styles.controls} ${styles.range}`}>
          <NumberField
            aria-label="시작 슬라이드"
            value={rangeDraft?.from ?? overlay.from}
            min={1}
            max={Math.max(1, count)}
            updateOn="commit"
            readOnly={reason !== undefined}
            invalid={rangeReason !== undefined}
            invalidReason={rangeReason}
            title={reason}
            onChange={from => range({from})}
          />
          <span>부터</span>
          <NumberField
            aria-label="끝 슬라이드"
            value={rangeDraft?.to ?? overlay.to}
            min={1}
            max={Math.max(1, count)}
            updateOn="commit"
            readOnly={reason !== undefined}
            invalid={rangeReason !== undefined}
            invalidReason={rangeReason}
            title={reason}
            onChange={to => range({to})}
          />
          <span>까지</span>
        </div>
      )}
    </PropertyRow>
  );
}
