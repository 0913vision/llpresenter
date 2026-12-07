import {useEffect, useId, useState, type JSX} from 'react';
import {
  fillTemplate,
  templateVariables,
  type WorshipSnapshot,
} from '@core/youtube';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {useChoicePopup} from '@renderer/ui/choices/useChoicePopup';
import menuStyles from '@renderer/ui/menus/Menu.module.css';
import {Popover} from '@renderer/ui/popups/Popover';
import styles from './YoutubeTemplateField.module.css';

const LABEL = '변수 도움말';
const VARIABLE_LABELS: Readonly<Record<string, string>> = {
  '{년}': '현재 연도',
  '{월}': '현재 월',
  '{일}': '현재 일',
  '{방송 링크}': 'YouTube 방송 링크',
  '{예배}': '예배 이름',
  '{설교 제목}': '첫 설교 제목',
  '{본문}': '성경 본문 범위',
};
const SECTION_FORMS = [
  '{구역.번호}',
  '{구역.종류.번호}',
  '{구역.*}',
  '{구역.종류.*}',
  '{구역.마지막}',
  '{구역.종류.마지막}',
];
const SONG_FORMS = ['{구역.곡.번호.장}', '{구역.곡.번호.제목}'];

function variableLabel(variable: string): string {
  const label = VARIABLE_LABELS[variable];
  if (label !== undefined) return label;
  if (variable.endsWith('.장}')) return '찬송가 장 번호';
  if (variable.endsWith('.제목}')) return '곡 제목';
  if (variable.endsWith('.*}')) return '항목 제목 목록';
  if (variable.endsWith('.마지막}')) return '마지막 항목 제목';
  return '번호에 해당하는 항목 제목';
}

function VariablePopover({
  anchor,
  id,
  label,
  snapshot,
  onClose,
}: {
  readonly anchor: HTMLButtonElement;
  readonly id: string;
  readonly label: string;
  readonly snapshot: WorshipSnapshot;
  readonly onClose: () => void;
}): JSX.Element {
  const {surface, onKeyDown} = useChoicePopup({
    anchor,
    onClose,
    onEscape: onClose,
    closeWithinLayers: true,
  });
  useEffect(() => {
    surface.current?.querySelector('ul')?.focus({preventScroll: true});
  }, [surface]);
  const variables = templateVariables(snapshot.sections);
  const referenceForms = [
    ...(variables.some(variable => variable.includes('.'))
      ? []
      : SECTION_FORMS),
    ...(variables.some(variable => variable.endsWith('.장}'))
      ? []
      : SONG_FORMS),
  ];

  return (
    <Popover>
      <div
        className={menuStyles.layer}
        data-over-modal={
          anchor.closest('[role="dialog"]') !== null || undefined
        }
      >
        <div
          ref={surface}
          id={id}
          role="dialog"
          aria-label={label}
          className={menuStyles.menu}
          onKeyDown={onKeyDown}
          onBlur={event => {
            if (
              event.relatedTarget instanceof Node &&
              !event.currentTarget.contains(event.relatedTarget) &&
              !anchor.contains(event.relatedTarget)
            ) {
              onClose();
            }
          }}
        >
          <ul
            className={`${menuStyles.scroll} ${styles.variableRows}`}
            tabIndex={-1}
          >
            {[...variables, ...referenceForms].map(variable => {
              const value = fillTemplate(variable, snapshot);
              return (
                <li key={variable} className={styles.variableRow}>
                  <code>{variable}</code>
                  <span>{variableLabel(variable)}</span>
                  {value && value !== variable ? (
                    <span className={styles.variableValue}>{value}</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </Popover>
  );
}

export function YoutubeVariableHelp({
  fieldLabel,
  snapshot,
  size,
  className,
}: {
  readonly fieldLabel: string;
  readonly snapshot: WorshipSnapshot;
  readonly size: 'sm' | 'md';
  readonly className?: string | undefined;
}): JSX.Element {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const id = useId();
  const label = `${fieldLabel} ${LABEL}`;
  return (
    <>
      <IconButton
        icon="info"
        label={label}
        title={LABEL}
        size={size}
        className={className}
        aria-expanded={anchor !== undefined}
        aria-controls={anchor === undefined ? undefined : id}
        onClick={event =>
          setAnchor(anchor === undefined ? event.currentTarget : undefined)
        }
      />
      {anchor === undefined ? null : (
        <VariablePopover
          anchor={anchor}
          id={id}
          label={label}
          snapshot={snapshot}
          onClose={() => setAnchor(undefined)}
        />
      )}
    </>
  );
}
