import type {JSX} from 'react';
import {alignmentMinimum, type Alignment} from '@core/canvas';
import {IconButton} from '../buttons/IconButton';
import {PropertyControl, PropertyGroup} from '../panels/PropertyRow';
import styles from './CanvasEditor.module.css';

const COMMANDS = [
  ['left', '왼쪽 맞춤', 'align-object-left'],
  ['center', '가운데 맞춤', 'align-object-center'],
  ['right', '오른쪽 맞춤', 'align-object-right'],
  ['top', '위쪽 맞춤', 'align-object-top'],
  ['middle', '중간 맞춤', 'align-object-middle'],
  ['bottom', '아래쪽 맞춤', 'align-object-bottom'],
  ['distributeX', '가로 간격을 동일하게', 'distribute-objects-x'],
  ['distributeY', '세로 간격을 동일하게', 'distribute-objects-y'],
] as const satisfies ReadonlyArray<readonly [Alignment, string, string]>;

function unavailable(command: Alignment, count: number): string | undefined {
  if (count === 0) return '선택한 개체가 없습니다';
  return count < alignmentMinimum(command)
    ? '개체를 세 개 이상 선택하십시오'
    : undefined;
}

/** The object arrangement controls shared by both design inspectors. */
export function CanvasAlignment({
  count,
  readOnlyReason,
  onAlign,
}: {
  readonly count: number;
  readonly readOnlyReason?: string | undefined;
  readonly onAlign: (command: Alignment) => void;
}): JSX.Element {
  return (
    <PropertyGroup title="정렬">
      <PropertyControl>
        <span className={styles.alignment}>
          {COMMANDS.map(([command, label, icon]) => {
            const reason = unavailable(command, count) ?? readOnlyReason;
            return (
              <IconButton
                key={command}
                icon={icon}
                label={label}
                disabled={reason !== undefined}
                title={reason}
                onClick={() => onAlign(command)}
              />
            );
          })}
        </span>
      </PropertyControl>
    </PropertyGroup>
  );
}
