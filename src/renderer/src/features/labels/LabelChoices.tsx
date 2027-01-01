import {labelInk} from '@renderer/ui/labels/labelInk';
import type {JSX} from 'react';
import {Icon} from '@renderer/ui/Icon';
import {classNames} from '@renderer/ui/classNames';
import {menuItemRole, type MenuEntry} from '@renderer/ui/menus/menuModel';
import {Tooltip} from '@renderer/ui/popups/Tooltip';
import {useButtonPress} from '@renderer/ui/buttons/press';
import menuStyles from '@renderer/ui/menus/Menu.module.css';
import styles from './LabelMenu.module.css';

/** The rows of the 이름표 menu, drawn as buttons that act on release. */
export function LabelChoices({
  entries,
  prefix,
  columns = 1,
}: {
  readonly prefix: string;
  readonly columns?: number;
  readonly entries: readonly MenuEntry[];
}): JSX.Element {
  const press = useButtonPress<HTMLButtonElement>({
    disabled: false,
    onPress: event => {
      const row = entries.find(
        item => item.id === event.currentTarget.dataset.choiceId,
      );
      if (row?.kind === 'item' && !row.disabled) row.onSelect?.();
    },
  });
  const renderEntry = (entry: MenuEntry): JSX.Element | null => {
    if (entry.kind === 'separator') {
      return (
        <div key={entry.id} role="separator" className={menuStyles.separator} />
      );
    }
    if (entry.kind !== 'item') return null;
    return (
      <Tooltip
        key={entry.id}
        text={entry.title ?? (entry.id.startsWith('label:') ? entry.label : '')}
      >
        <button
          {...press}
          type="button"
          role={menuItemRole(entry)}
          aria-checked={entry.check ? entry.checked : undefined}
          aria-disabled={entry.disabled ?? undefined}
          id={prefix + encodeURIComponent(entry.id)}
          data-choice
          data-choice-id={entry.id}
          tabIndex={-1}
          className={classNames(menuStyles.item, styles.choice)}
        >
          {entry.checked ? (
            <span className={menuStyles.lead}>
              <Icon name="check" size={14} />
            </span>
          ) : null}
          {entry.swatch === undefined ? null : (
            <span
              className={menuStyles.swatch}
              data-color={entry.swatch}
              style={{
                backgroundColor: labelInk(entry.swatch)['--label-fill'],
              }}
            />
          )}
          <span className={menuStyles.label}>{entry.label}</span>
        </button>
      </Tooltip>
    );
  };
  const labelEntries = entries.filter(entry => entry.id.startsWith('label:'));
  const rows = Math.ceil(labelEntries.length / columns);
  return (
    <>
      {entries
        .filter(entry => entry.id === 'none' || entry.id === 'labels')
        .map(renderEntry)}
      <div className={classNames(menuStyles.scroll, styles.labelScroll)}>
        <div
          className={styles.columns}
          data-columns={columns}
          style={{gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`}}
        >
          {Array.from({length: columns}, (_, column) => (
            <div key={column}>
              {labelEntries
                .slice(column * rows, (column + 1) * rows)
                .map(renderEntry)}
            </div>
          ))}
        </div>
      </div>
      {entries
        .filter(entry => entry.id === 'actions' || entry.id === 'manage')
        .map(renderEntry)}
    </>
  );
}
