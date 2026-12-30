import {historyFocusRequest} from '@renderer/platform/undo/historyFocus';
import {
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  listKeyTarget,
  useRowRange,
  useShowSelected,
} from '@renderer/ui/lists/selection/useRowRange';
import {textBoxHasKey} from '@renderer/ui/fields/textEntry';
import {rovingTabStop} from '@renderer/ui/lists/selection/roving';
import type {Timer} from '@core/schema/tools/timers';
import type {LlpApi} from '@contracts/ipc/api';
import {TimerRow, TimerRowControls} from './TimerRow';
import type {Notice} from '@renderer/ui/popups/notices';
import {useReflow} from '@renderer/ui/panels/useReflow';
import styles from './TimerTab.module.css';

const INITIAL_ROWS = 4;
const OVERSCAN = 2;
function rowHeight(list: HTMLElement): number {
  return (
    list.querySelector<HTMLElement>('[data-timer-row]')?.getBoundingClientRect()
      .height ?? 0
  );
}

/** The part of a timer row that takes the focus. */
function focusTarget(row: HTMLElement): HTMLElement {
  return (
    row.querySelector<HTMLElement>('button') ??
    row.querySelector<HTMLElement>('[role=group]') ??
    row
  );
}

/** The 타이머 rows, drawing only the ones in view. */
export function WindowedTimers({
  api,
  timers,
  historyFocus,
  editable = false,
  copyReason,
  onProblem,
  onRemove,
  draftRow,
  onInlineEdit,
}: {
  readonly api: LlpApi;
  readonly timers: readonly Timer[];
  readonly historyFocus?: Timer['id'] | undefined;
  readonly editable?: boolean;
  readonly copyReason?: string | undefined;
  readonly onProblem?: ((notice: Notice) => void) | undefined;
  readonly onRemove?: ((timer: Timer) => void) | undefined;
  readonly draftRow?:
    | {
        readonly id: Timer['id'];
        readonly pending: boolean;
        readonly editor: ReactNode;
      }
    | undefined;
  readonly onInlineEdit?:
    ((timer: Timer, kind?: Timer['kind']) => void) | undefined;
}): JSX.Element {
  const count = timers.length + (draftRow?.pending ? 1 : 0);
  const [currentId, setCurrentId] = useState<Timer['id']>();
  const {viewport, start, end, view, measure, show} = useRowRange({
    count,
    rowHeight,
    initialRows: INITIAL_ROWS,
    overscan: OVERSCAN,
  });
  const editIndex = draftRow
    ? draftRow.pending
      ? timers.length
      : timers.findIndex(timer => timer.id === draftRow.id)
    : -1;
  useShowSelected(editIndex, view.row, show);
  const mounted = timers.slice(start, end);
  const tabStop =
    start +
    rovingTabStop(
      mounted.map(() => true),
      mounted.findIndex(timer => timer.id === currentId),
    );
  const visible = Array.from(
    {length: end - start},
    (_, offset) => start + offset,
  );
  if (editIndex >= 0 && (editIndex < start || editIndex >= end)) {
    visible.push(editIndex);
    visible.sort((a, b) => a - b);
  }
  useReflow(viewport, {
    ids: timers.map(timer => timer.id),
    selector: '[data-reflow-id]',
    attribute: 'data-reflow-id',
    scope: 'timers',
  });
  const pendingFocus = useRef<{index: number; current: () => boolean} | null>(
    null,
  );
  const previousFocus = useRef(historyFocus);
  const historyIndex = timers.findIndex(timer => timer.id === historyFocus);
  useLayoutEffect(() => {
    if (historyIndex < 0 || previousFocus.current === historyFocus) return;
    previousFocus.current = historyFocus;
    pendingFocus.current = {
      index: historyIndex,
      current: historyFocusRequest(),
    };
    show(historyIndex);
  }, [historyIndex, historyFocus, show]);
  useLayoutEffect(() => {
    const request = pendingFocus.current;
    if (!request) return;
    if (!request.current()) {
      pendingFocus.current = null;
      return;
    }
    const {index} = request;
    if (index < start || index >= end) return;
    const row = viewport.current?.querySelector<HTMLElement>(
      `[data-timer-row="${index}"]`,
    );
    if (row) focusTarget(row).focus({preventScroll: true});
    pendingFocus.current = null;
  }, [start, end, view.top, viewport, historyFocus]);
  const navigate = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      textBoxHasKey(event.target) ||
      (event.target instanceof Element &&
        event.target.closest('form') !== null) ||
      timers.length === 0
    ) {
      return;
    }
    const row =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-timer-row]')
        : null;
    if (row === null && event.target !== event.currentTarget) return;
    const current = Number(row?.dataset['timerRow'] ?? -1);
    const target = listKeyTarget(event.key, current, timers.length);
    const node = viewport.current;
    if (target === undefined || !node) return;
    event.preventDefault();
    event.stopPropagation();
    pendingFocus.current = {index: target, current: historyFocusRequest()};
    show(target);
    const rendered = node.querySelector<HTMLElement>(
      `[data-timer-row="${target}"]`,
    );
    if (rendered) {
      focusTarget(rendered).focus({preventScroll: true});
      pendingFocus.current = null;
    }
  };
  return (
    <div
      className={styles.list}
      ref={viewport}
      role="list"
      aria-label="타이머 목록"
      tabIndex={-1}
      onScroll={measure}
      onKeyDown={navigate}
    >
      <div className={styles.rows} style={{height: view.row * count}}>
        {visible.map(index => {
          const timer = timers[index];
          const editor = index === editIndex ? draftRow?.editor : undefined;
          return (
            <div
              key={timer?.id ?? draftRow?.id}
              className={styles.slot}
              data-timer-row={index}
              data-reflow-id={timer?.id}
              role="listitem"
              tabIndex={-1}
              onFocus={() => {
                if (timer) setCurrentId(timer.id);
              }}
              style={{top: index * view.row}}
            >
              {timer ? (
                <TimerRow
                  api={api}
                  timer={timer}
                  tabIndex={index === tabStop ? 0 : -1}
                  editable={editable}
                  copyReason={copyReason}
                  onProblem={onProblem}
                  onRemove={onRemove}
                  editor={editor}
                  onInlineEdit={onInlineEdit}
                />
              ) : (
                <div className={styles.row}>
                  <TimerRowControls>{editor}</TimerRowControls>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
