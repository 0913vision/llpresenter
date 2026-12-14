import type {JSX} from 'react';
import type {BroadcastSettings} from '@core/schema/youtube/youtube';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {PropertyRow} from '@renderer/ui/panels/PropertyRow';
import type {ControlSize} from '@renderer/ui/types';
import {YoutubeEditRow} from './YoutubeEditRow';

type Privacy = BroadcastSettings['privacy'];
const PRIVACY_OPTIONS = [
  {value: 'public', label: '공개'},
  {value: 'unlisted', label: '일부 공개'},
  {value: 'private', label: '비공개'},
] as const;

export function youtubePrivacyLabel(privacy: Privacy): string {
  return PRIVACY_OPTIONS.find(option => option.value === privacy)?.label ?? '';
}

export function YoutubePrivacy({
  value,
  onChange,
  disabled,
  size,
  changed,
}: {
  readonly value: Privacy | undefined;
  readonly onChange: (value: Privacy) => void;
  readonly disabled?: boolean | undefined;
  readonly size?: ControlSize | undefined;
  readonly changed?: boolean | undefined;
}): JSX.Element {
  const Row = changed === undefined ? PropertyRow : YoutubeEditRow;
  return (
    <Row
      label="공개 범위"
      changed={changed ?? false}
      placement={changed === undefined ? undefined : 'tools'}
    >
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
    </Row>
  );
}
