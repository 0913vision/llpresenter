import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type JSX,
} from 'react';
import {classNames} from '@renderer/ui/classNames';
import {Popover} from '@renderer/ui/popups/Popover';
import menuStyles from '@renderer/ui/menus/Menu.module.css';
import {LabelChoices} from './LabelChoices';
import {LabelManagerDialog} from './LabelManagerDialog';
import {labelMenuEntries} from './labelMenuEntries';
import {labelColumnCount, labelGridTarget} from './labelGrid';
import {useChoicePopup} from '@renderer/ui/choices/useChoicePopup';
import type {LabelCatalog} from './labelCatalog';
import styles from './LabelMenu.module.css';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';

function comparisonName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

interface LabelMenuProps {
  readonly store: LabelCatalog;
  readonly anchor: HTMLElement;
  readonly selected: string | undefined;
  readonly onChoose: (name: string | undefined) => void;
  readonly onClose: (restoreFocus: boolean) => void;
}

/** Picks a label or opens the shared catalog manager. */
export function LabelMenu({
  store,
  anchor,
  selected,
  onChoose,
  onClose,
}: LabelMenuProps): JSX.Element {
  const {labels: document, busy} = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
  );
  const labels = document?.value.labels ?? [];
  const [managing, setManaging] = useState(false);
  const nameBox = useRef<HTMLInputElement>(null);
  const wasManaging = useRef(false);
  const [typed, setTyped] = useState(selected ?? '');
  const [filtering, setFiltering] = useState(false);
  const prefix = useId();
  const key = comparisonName(typed);
  const visibleLabels = filtering
    ? labels.filter(label => comparisonName(label.name).includes(key))
    : labels;
  const columns = labelColumnCount(
    document?.value.menuColumns ?? 'auto',
    visibleLabels.length,
  );
  const index = labels.findIndex(label => comparisonName(label.name) === key);
  const match = labels[index];
  const choiceId = key === '' ? 'none' : match && `label:${match.name}`;
  const activeId =
    choiceId === undefined || busy
      ? undefined
      : prefix + encodeURIComponent(choiceId);
  const {surface, onKeyDown} = useChoicePopup({
    anchor,
    activeId,
    onClose: restoreFocus => {
      if (!managing) onClose(restoreFocus);
    },
    onEscape: () => onClose(true),
  });
  useLayoutEffect(() => {
    nameBox.current?.focus();
    nameBox.current?.select();
  }, []);
  useEffect(() => {
    if (!managing && wasManaging.current) {
      surface.current
        ?.querySelector<HTMLElement>('[data-choice-id="manage"]')
        ?.focus();
    }
    wasManaging.current = managing;
  }, [managing, surface]);
  const choose = (value: string | undefined): void => {
    if (busy) return;
    onChoose(value);
    onClose(true);
  };
  const chooseTyped = (value: string): void => {
    const trimmed = value.trim();
    if (trimmed === '') {
      choose(undefined);
      return;
    }
    choose(match?.name ?? trimmed);
  };
  const firstRow = (): HTMLElement | null =>
    surface.current?.querySelector<HTMLElement>('[data-choice]') ?? null;
  return (
    <Popover>
      <>
        <div className={menuStyles.layer}>
          <div
            ref={surface}
            hidden={managing}
            role="menu"
            aria-label="이름표"
            data-check-column="true"
            className={classNames(menuStyles.menu, styles.popup)}
            onKeyDown={event => {
              if (
                event.key === 'ArrowUp' &&
                !isComposing(event) &&
                !hasModifier(event) &&
                event.target === firstRow()
              ) {
                event.preventDefault();
                nameBox.current?.focus();
                return;
              }
              if (
                !isComposing(event) &&
                !hasModifier(event) &&
                event.target instanceof HTMLElement &&
                event.target.dataset.choiceId?.startsWith('label:')
              ) {
                const rows = [
                  ...event.currentTarget.querySelectorAll<HTMLElement>(
                    '[data-choice-id^="label:"]',
                  ),
                ];
                const index = rows.indexOf(event.target);
                if (index === 0 && event.key === 'ArrowUp') {
                  event.preventDefault();
                  firstRow()?.focus();
                  return;
                }
                if (index === rows.length - 1 && event.key === 'ArrowDown') {
                  event.preventDefault();
                  event.currentTarget
                    .querySelector<HTMLElement>('[data-choice-id="manage"]')
                    ?.focus();
                  return;
                }
                const next = labelGridTarget({
                  index,
                  count: rows.length,
                  columns,
                  key: event.key,
                });
                if (next !== undefined) {
                  event.preventDefault();
                  rows[next]?.focus();
                  return;
                }
              }
              onKeyDown(event);
            }}
            onBlur={event => {
              const target = event.relatedTarget;
              if (
                !managing &&
                target instanceof Element &&
                !event.currentTarget.contains(target) &&
                target.closest('[data-llp-layer="dialog"]') === null
              ) {
                onClose(false);
              }
            }}
          >
            <div className={menuStyles.search}>
              <input
                ref={nameBox}
                className={menuStyles.searchInput}
                aria-label="이름 적기"
                maxLength={SLIDE_LIMITS.label}
                defaultValue={selected ?? ''}
                aria-activedescendant={activeId}
                onChange={event => {
                  setTyped(event.currentTarget.value);
                  setFiltering(true);
                }}
                onKeyDown={event => {
                  if (event.key === 'Escape') return;
                  event.stopPropagation();
                  if (isComposing(event)) return;
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    chooseTyped(event.currentTarget.value);
                  } else if (event.key === 'ArrowDown' && !hasModifier(event)) {
                    event.preventDefault();
                    firstRow()?.focus();
                  }
                }}
              />
            </div>
            <LabelChoices
              prefix={prefix}
              columns={columns}
              entries={labelMenuEntries({
                labels: visibleLabels,
                selected,
                choose,
                manage: () => setManaging(true),
              })}
            />
          </div>
        </div>
        {managing ? (
          <LabelManagerDialog
            store={store}
            onClose={() => {
              setManaging(false);
            }}
          />
        ) : null}
      </>
    </Popover>
  );
}
