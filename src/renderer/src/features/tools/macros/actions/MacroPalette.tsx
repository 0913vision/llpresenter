import {
  Fragment,
  useEffect,
  useId,
  useState,
  type KeyboardEvent,
  type JSX,
} from 'react';
import type {MacroActionKind} from '@core/schema/tools/macros';
import {useShowFieldFocus} from '@renderer/platform/useShowFieldFocus';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {Icon} from '@renderer/ui/Icon';
import {Tooltip} from '@renderer/ui/popups/Tooltip';
import {classNames} from '@renderer/ui/classNames';
import {EmptyState} from '@renderer/ui/lists/EmptyState';
import {nextPointed} from '@renderer/ui/lists/nextPointed';
import {ROW_POINTER_CLASS} from '@renderer/ui/lists/rowPointer';
import rows from '@renderer/ui/lists/PaletteRows.module.css';
import {MACRO_ACTIONS} from './macroActionCatalog';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {TextField} from '@renderer/ui/fields/TextField';
import {MACRO_ACTION_MIME, searchMacroPalette} from './macroPaletteCatalog';
import styles from './MacroPalette.module.css';

/**
 * The searchable palette of the 동작 kinds to put in a macro; `onChoose` takes a
 * kind.
 */
export function MacroPalette({
  onChoose,
  onClose,
  disabledReason,
}: {
  readonly onChoose: (kind: MacroActionKind) => void;
  readonly disabledReason?: string | undefined;
  readonly onClose: () => void;
}): JSX.Element {
  const [query, setQuery] = useState('');
  const groups = searchMacroPalette(query);
  const actions = groups.flatMap(group => group.actions);
  const [pointed, setPointed] = useState(-1);
  const listId = useId();
  const rowId = (kind: MacroActionKind) => `${listId}-${kind}`;
  const active = actions[pointed];
  const activeId = active ? rowId(active.kind) : undefined;
  useEffect(() => {
    if (activeId) {
      document.getElementById(activeId)?.scrollIntoView({block: 'nearest'});
    }
  }, [activeId]);
  const focus = useShowFieldFocus();
  const close = (): void => {
    onClose();
    focus.restore();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (isComposing(event) || hasModifier(event)) return;
    const {key} = event;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      setPointed(nextPointed(pointed, key, actions.length));
      return;
    }
    if (key !== 'Enter' && (key !== 'Escape' || query !== '')) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      close();
      return;
    }
    const chosen = active ?? actions[0];
    if (chosen && disabledReason === undefined) onChoose(chosen.kind);
  };
  return (
    <section
      onFocusCapture={focus.onFocusCapture}
      aria-label="동작 팔레트"
      className={styles.root}
    >
      <div className={styles.header}>
        <strong>동작 팔레트</strong>
        <IconButton icon="x" label="동작 팔레트 닫기" onClick={close} />
      </div>
      <TextField
        aria-label="동작 찾기"
        placeholder="동작 찾기"
        value={query}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded
        aria-controls={listId}
        aria-activedescendant={activeId}
        onChange={value => {
          setQuery(value);
          setPointed(-1);
        }}
        className={styles.field}
        autoFocus
        onKeyDown={onKeyDown}
        clearable
      />
      <div role="listbox" id={listId} aria-label="동작 팔레트">
        {groups.map(group => (
          <section role="group" key={group.label} aria-label={group.label}>
            <div className={rows.group}>{group.label}</div>
            {group.actions.map(action => {
              const row = (
                <button
                  type="button"
                  role="option"
                  id={rowId(action.kind)}
                  aria-selected={active === action}
                  aria-disabled={disabledReason !== undefined}
                  className={classNames(
                    rows.row,
                    ROW_POINTER_CLASS,
                    styles.row,
                  )}
                  draggable={disabledReason === undefined}
                  onDragStart={event => {
                    event.dataTransfer.effectAllowed = 'copy';
                    event.dataTransfer.setData(MACRO_ACTION_MIME, action.kind);
                  }}
                  onClick={() => {
                    if (disabledReason === undefined) onChoose(action.kind);
                  }}
                >
                  <Icon name={MACRO_ACTIONS[action.kind].icon} size={16} />
                  <span>{action.label}…</span>
                </button>
              );
              return disabledReason === undefined ? (
                <Fragment key={action.kind}>{row}</Fragment>
              ) : (
                <Tooltip key={action.kind} text={disabledReason}>
                  {row}
                </Tooltip>
              );
            })}
          </section>
        ))}
      </div>
      {groups.length === 0 ? <EmptyState text="검색 결과 없음" /> : null}
    </section>
  );
}
