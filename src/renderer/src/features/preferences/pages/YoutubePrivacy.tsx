import type {JSX} from 'react';
import type {BroadcastSettings} from '@core/schema/youtube/youtube';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {PropertyRow} from '@renderer/ui/panels/PropertyRow';
import type {ControlSize} from '@renderer/ui/types';

type Privacy = BroadcastSettings['privacy'];
const PRIVACY_OPTIONS = [
  {value: 'public', label: '공개'},
  {value: 'unlisted', label: '일부 공개'},
  {value: 'private', label: '비공개'},
] as const;

export function YoutubePrivacy({
  value,
  onChange,
  disabled,
  size,
}: {
  readonly value: Privacy | undefined;
  readonly onChange: (value: Privacy) => void;
  readonly disabled?: boolean | undefined;
  readonly size?: ControlSize | undefined;
}): JSX.Element {
  return (
    <PropertyRow label="공개 범위">
      {({controlId, labelId}) => (
        <SelectMenu
          id={controlId}
          aria-labelledby={labelId}
          menuLabel="공개 범위"
          options={PRIVACY_OPTIONS}
          value={value}
          onChange={onChange}
          disabled={disabled}
          size={size}
          block
        />
      )}
    </PropertyRow>
  );
}
