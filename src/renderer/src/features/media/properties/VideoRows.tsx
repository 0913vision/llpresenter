import {MEDIA_END_OPTIONS} from '@renderer/ui/choices/mediaChoices';
import {SegmentedControl} from '@renderer/ui/choices/SegmentedControl';
import {PropertyCheckRow, PropertyRow} from '@renderer/ui/panels/PropertyRow';

interface VideoRow<T> {
  readonly value: T;
  readonly disabled: boolean;
  readonly onChange: (value: T) => void;
}

export function VideoEndRow({
  value,
  disabled,
  onChange,
}: VideoRow<'loop' | 'stop'>) {
  return (
    <PropertyRow label="끝나면">
      {({controlId, labelId}) => (
        <SegmentedControl
          id={controlId}
          labelledBy={labelId}
          fill
          disabled={disabled}
          options={MEDIA_END_OPTIONS}
          value={value}
          onChange={onChange}
        />
      )}
    </PropertyRow>
  );
}

export function VideoSoundRow({value, disabled, onChange}: VideoRow<boolean>) {
  return (
    <PropertyCheckRow
      label="소리 켜기"
      checked={value}
      disabled={disabled}
      onChange={onChange}
    />
  );
}
