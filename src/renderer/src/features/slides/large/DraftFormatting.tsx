import type {JSX} from 'react';
import {ToolbarButton} from '@renderer/ui/buttons/ToolbarButton';
import {SegmentedControl} from '@renderer/ui/choices/SegmentedControl';
import {NumberField} from '@renderer/ui/fields/NumberField';
import {
  Properties,
  PropertyGroup,
  PropertyRow,
} from '@renderer/ui/panels/PropertyRow';
import {ColorProperty} from '@renderer/ui/panels/ColorProperty';
import {useDraftBox} from './draftBoxState';

export function DraftFormatting({
  scope,
}: {
  readonly scope: string;
}): JSX.Element {
  const {bold, color, size, align} = useDraftBox();
  return (
    <Properties>
      <PropertyGroup title={scope}>
        <PropertyRow label="굵게">
          {() => (
            <ToolbarButton
              compact
              icon="textaa"
              label="굵게"
              pressed={bold}
              onPressedChange={next => useDraftBox.setState({bold: next})}
            />
          )}
        </PropertyRow>
        <ColorProperty
          label="글꼴 색"
          value={color}
          reason={undefined}
          commit={next => useDraftBox.setState({color: next})}
        />
        <PropertyRow label="크기">
          {({controlId}) => (
            <NumberField
              id={controlId}
              value={size}
              min={1}
              max={400}
              onChange={next => useDraftBox.setState({size: next})}
            />
          )}
        </PropertyRow>
        <PropertyRow label="맞춤">
          {({controlId, labelId}) => (
            <SegmentedControl
              id={controlId}
              labelledBy={labelId}
              fill
              value={align}
              options={[
                {value: 'left', label: '왼쪽 맞춤', icon: 'aleft'},
                {value: 'center', label: '가운데 맞춤', icon: 'acenter'},
                {value: 'right', label: '오른쪽 맞춤', icon: 'aright'},
              ]}
              onChange={next => useDraftBox.setState({align: next})}
            />
          )}
        </PropertyRow>
      </PropertyGroup>
    </Properties>
  );
}
