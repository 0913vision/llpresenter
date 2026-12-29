import {useState, type KeyboardEvent, type JSX} from 'react';
import type {MacroActionKind} from '@core/schema/tools/macros';
import {useShowFieldFocus} from '@renderer/platform/useShowFieldFocus';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {Button} from '@renderer/ui/buttons/Button';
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
  const focus = useShowFieldFocus();
  const close = (): void => {
    onClose();
    focus.restore();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (isComposing(event) || hasModifier(event)) return;
    if (event.key !== 'Enter' && (event.key !== 'Escape' || query !== '')) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      close();
      return;
    }
    const first = groups[0]?.actions[0];
    if (first && disabledReason === undefined) onChoose(first.kind);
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
        onChange={setQuery}
        block
        autoFocus
        onKeyDown={onKeyDown}
        clearable
      />
      {groups.map(group => (
        <section
          key={group.label}
          aria-label={group.label}
          className={styles.group}
        >
          <strong>{group.label}</strong>
          {group.actions.map(action => (
            <Button
              key={action.kind}
              variant="ghost"
              disabled={disabledReason !== undefined}
              title={disabledReason}
              draggable={disabledReason === undefined}
              onDragStart={event => {
                event.dataTransfer.effectAllowed = 'copy';
                event.dataTransfer.setData(MACRO_ACTION_MIME, action.kind);
              }}
              onClick={() => onChoose(action.kind)}
            >
              {action.label}…
            </Button>
          ))}
        </section>
      ))}
    </section>
  );
}
