import {logFailure} from '@renderer/platform/logFailure';
import {NAME_LIMIT} from '@core/schema/common/primitives';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {Fragment, useContext, useLayoutEffect, useState, type JSX} from 'react';
import {limitReason} from '@core/common/limitReason';
import {parseMacroCollectionId} from '@core/schema/common/ids';
import {
  MACRO_FILE_LIMITS,
  type MacroCollection,
} from '@core/schema/tools/macros';
import {Icon} from '@renderer/ui/Icon';
import {Select} from '@renderer/ui/choices/Select';
import {classNames} from '@renderer/ui/classNames';
import {Popover, PopoverFocus} from '@renderer/ui/popups/Popover';
import {isInPopoverOrDialog} from '@renderer/ui/popups/layers';
import type {Notice} from '@renderer/ui/popups/notices';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {isComposing} from '@renderer/ui/fields/ime';
import {ListInsertLine} from '@renderer/ui/lists/ListRow';
import {stepMove} from '@renderer/ui/lists/drag/reorder';
import {useChoicePopup} from '@renderer/ui/choices/useChoicePopup';
import menuStyles from '@renderer/ui/menus/Menu.module.css';
import type {MacroCollectionEdit} from './macroCollectionEdits';
import {useCollectionEditing} from '../useMacroWrites';
import {MacroCollectionMenu} from './macroCollectionMenuEntries';
import {MacroCollectionRow} from './MacroCollectionRow';
import {useCollectionDrag} from './useCollectionDrag';
import styles from './MacroCollectionPicker.module.css';
import type {MenuAnchor} from '@renderer/ui/menus/menuModel';

const ALL = 'all';
interface CollectionProps {
  readonly collections: readonly MacroCollection[];
  readonly value: MacroCollection['id'] | undefined;
  readonly locked: boolean;
  readonly onChange: (id: MacroCollection['id'] | undefined) => void;
  readonly onDelete: (item: MacroCollection) => void;
  readonly onProblem?: ((notice: Notice) => void) | undefined;
  readonly onNew?: (() => void) | undefined;
}

/** The row under the 모음 that makes a new one. */
function NewCollectionRow({
  disabled,
  onAdd,
}: {
  readonly disabled: boolean;
  readonly onAdd: () => void;
}): JSX.Element {
  return (
    <div
      role="button"
      tabIndex={-1}
      data-choice=""
      className={classNames(menuStyles.item, styles.row)}
      aria-disabled={disabled ? true : undefined}
      onClick={onAdd}
      onKeyDown={event => {
        if (
          !hasModifier(event) &&
          !isComposing(event) &&
          (event.key === 'Enter' || event.key === ' ')
        ) {
          event.preventDefault();
          onAdd();
        }
      }}
    >
      <span className={menuStyles.icon}>
        <Icon name="plus" size={16} />
      </span>
      <span className={menuStyles.label}>새 매크로 모음</span>
    </div>
  );
}

function CollectionPopover({
  anchor,
  onClose,
  ...props
}: CollectionProps & {
  readonly anchor: HTMLElement;
  readonly onClose: () => void;
}): JSX.Element {
  const {collections, value, onChange, onDelete} = props;
  const workspaceFocus = useContext(PopoverFocus);
  const {busy, run} = useCollectionEditing(props.onProblem);
  const locked = props.locked || busy || window.llp === undefined;
  const [context, setContext] = useState<{
    id: string;
    anchor: MenuAnchor;
  } | null>(null);
  const [renaming, setRenaming] = useState<MacroCollection['id'] | null>(null);
  const duplicateReason =
    collections.length >= MACRO_FILE_LIMITS.collections
      ? limitReason('모음', MACRO_FILE_LIMITS.collections)
      : undefined;
  const duplicate = (source: MacroCollection): void => {
    if (locked || duplicateReason !== undefined) return;
    const parsed = parseMacroCollectionId(crypto.randomUUID());
    if (!parsed.ok) return;
    const copyId = parsed.value;
    run({kind: 'duplicate', id: source.id, copyId}).then(
      saved => {
        if (saved) onChange(copyId);
      },
      (cause: unknown) =>
        console.error('Collection copy callback failed:', cause),
    );
  };
  const {surface, onKeyDown} = useChoicePopup({
    anchor,
    selectList: true,
    onClose,
    onEscape: onClose,
  });
  useLayoutEffect(() => {
    surface.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.focus();
  }, [surface, value]);
  const handoff = useMenuHandoff<{
    kind: 'rename' | 'delete';
    item: MacroCollection;
  }>(context !== null, action => {
    if (action.kind === 'rename') setRenaming(action.item.id);
    else {
      onDelete(action.item);
      onClose();
    }
  });
  const target = collections.find(item => item.id === context?.id);
  const choose = (id: MacroCollection['id'] | undefined): void => {
    onChange(id);
    onClose();
  };
  const save = (edit: MacroCollectionEdit, after?: () => void): void => {
    run(edit).then(
      saved => {
        if (saved) after?.();
      },
      (cause: unknown) => {
        logFailure(window.llp, 'Macro collection callback failed', cause);
      },
    );
  };
  /** Moves a collection one place up or down (Alt arrow keys). */
  const step = (item: MacroCollection, direction: 'up' | 'down'): void => {
    if (locked) return;
    const move = stepMove(
      collections.map(entry => entry.id),
      item.id,
      direction,
    );
    if (move !== undefined) {
      save({kind: 'move', id: item.id, before: move.before ?? undefined});
    }
  };
  const drag = useCollectionDrag({
    collections,
    locked,
    move: (id, before) => save({kind: 'move', id, before}),
  });
  const rows = [{id: ALL, name: '모든 매크로'}, ...collections];
  const cannotAdd =
    locked ||
    props.onNew === undefined ||
    collections.length >= MACRO_FILE_LIMITS.collections;
  const add = (): void => {
    if (!cannotAdd) props.onNew?.();
  };
  return (
    <>
      <Popover returnTo={workspaceFocus ? undefined : anchor}>
        <div className={menuStyles.layer}>
          <div
            ref={surface}
            role="dialog"
            aria-label="매크로 모음"
            className={menuStyles.menu}
            data-select-list=""
            onKeyDown={onKeyDown}
            onBlur={event => {
              if (
                event.relatedTarget instanceof Element &&
                !anchor.contains(event.relatedTarget) &&
                !isInPopoverOrDialog(event.relatedTarget)
              ) {
                onClose();
              }
            }}
          >
            <div
              role="listbox"
              aria-label="매크로 모음 목록"
              className={menuStyles.scroll}
              {...drag.list}
            >
              {rows.map(row => {
                const item = collections.find(item => item.id === row.id);
                const showContext = (anchor: MenuAnchor): void => {
                  onChange(item?.id);
                  setContext({id: row.id, anchor});
                };
                return (
                  <Fragment key={row.id}>
                    {drag.insertBefore !== undefined &&
                    drag.insertBefore === item?.id ? (
                      <ListInsertLine />
                    ) : null}
                    <MacroCollectionRow
                      name={row.name}
                      selected={row.id === (value ?? ALL)}
                      locked={locked}
                      drag={drag.row(item, renaming === row.id)}
                      rename={
                        renaming !== item?.id
                          ? undefined
                          : {
                              maxLength: NAME_LIMIT,
                              onCommit: name =>
                                run(
                                  {kind: 'rename', id: item.id, name},
                                  'saved',
                                ),
                              onClose: () => setRenaming(null),
                            }
                      }
                      onChoose={() => choose(item?.id)}
                      onMenu={showContext}
                      onDuplicate={
                        item === undefined ? undefined : () => duplicate(item)
                      }
                      onStep={direction => {
                        if (item !== undefined) step(item, direction);
                      }}
                    />
                  </Fragment>
                );
              })}
              {drag.insertBefore === null ? <ListInsertLine /> : null}
            </div>
            <div role="separator" className={menuStyles.separator} />
            <NewCollectionRow disabled={cannotAdd} onAdd={add} />
          </div>
        </div>
      </Popover>
      {context === null ? null : (
        <MacroCollectionMenu
          label="매크로 모음 메뉴"
          anchor={context.anchor}
          onClose={() => setContext(null)}
          actions={{
            reason:
              target === undefined
                ? '모든 매크로 모음은 편집할 수 없습니다.'
                : locked
                  ? '지금은 모음을 바꿀 수 없습니다.'
                  : undefined,
            duplicate: () => {
              if (target) duplicate(target);
            },
            duplicateReason,
            rename: () => {
              if (target) handoff({kind: 'rename', item: target});
            },
            remove: () => {
              if (target) handoff({kind: 'delete', item: target});
            },
          }}
        />
      )}
    </>
  );
}

/** The control that chooses which collection of macros is shown. */
export function MacroCollectionPicker(props: CollectionProps): JSX.Element {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const collection = props.collections.find(item => item.id === props.value);
  const close = (): void => setAnchor(null);
  return (
    <>
      <Select
        ref={setTrigger}
        block
        popup="dialog"
        data-select-list=""
        aria-label="매크로 모음"
        value={collection?.name ?? '모든 매크로'}
        expanded={anchor !== null}
        onExpandedChange={open => setAnchor(open ? trigger : null)}
        onBlur={event => {
          if (
            event.relatedTarget instanceof Element &&
            !isInPopoverOrDialog(event.relatedTarget)
          ) {
            setAnchor(null);
          }
        }}
      />
      {anchor === null ? null : (
        <CollectionPopover {...props} anchor={anchor} onClose={close} />
      )}
    </>
  );
}
