import {historyFocusRequest} from '@renderer/platform/undo/historyFocus';
import {settingsDeleteNotice} from '../settingsDeleteNotice';
import {logFailure} from '@renderer/platform/logFailure';
import {
  NOT_IN_THIS_WINDOW,
  NEWER_FILE_REASON,
} from '@renderer/platform/problemReasons';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {useCallback, useRef, useState, type KeyboardEvent} from 'react';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {isComposing} from '@renderer/ui/fields/ime';
import {isInTextEntry} from '@renderer/ui/fields/textEntry';
import {takeRowEnter} from '@renderer/ui/lists/rowEnter';
import {undoTimeline} from '@renderer/platform/undo/undoTimeline';
import type {settingsDeleteHistory} from '@renderer/platform/undo/settingsDeleteHistory';
import {useAlive} from '@renderer/ui/useAlive';
import {sendLive, useOutputs} from '@renderer/session/live';
import {type Notice, warningNotice} from '@renderer/ui/popups/notices';
import {useScreensSelection, type ScreensSelection} from '../selection';
import {useScreenEditor} from '../useScreenEditor';
import {SCREEN_NAME_PROBLEMS, SCREEN_SAVE_FAILED} from '../screenEditor';
import {lastOfKind, nameProblem, type ScreenRow} from '@core/screens';
import {ScreenContextMenu} from './screenMenuEntries';
import type {MenuAnchor} from '@renderer/ui/menus/menuModel';
import type {RenameContract} from '@renderer/ui/fields/renameContract';
import type {NamedDocument} from '@core/schema/app/settingsDocuments';
import {NAME_LIMIT} from '@core/schema/common/primitives';

/** Exposes row rename and confirmed removal through the same screen settings queue. */
export function useScreenRowActions(
  document: NamedDocument<'screens'> | null,
  onProblem: ((notice: Notice) => void) | undefined,
  {
    history,
    rows,
  }: {
    readonly history: ReturnType<typeof settingsDeleteHistory> | null;
    readonly rows: readonly ScreenRow[];
  },
) {
  const alive = useAlive();
  const editor = useScreenEditor(document, onProblem);
  const outputs = useOutputs();
  const [menu, setMenu] = useState<{id: string; anchor: MenuAnchor} | null>(
    null,
  );
  const [renaming, setRenaming] = useState<string | null>(null);
  const select = useScreensSelection(view => view.select);
  const pendingDelete = useRef<{
    current: () => boolean;
    selection: ScreensSelection;
    neighbor: string;
  } | null>(null);
  // NOTE(0913vision): The row can disappear before the edit reports success.
  const restoreRemovedRow = useCallback((id: string, fallback?: string) => {
    const current = useScreensSelection.getState();
    const pending = pendingDelete.current;
    if (pending?.selection === current.selection && !pending.current()) return;
    const target =
      pending?.selection === current.selection && pending.selection.id === id
        ? pending.neighbor
        : fallback;
    if (target !== undefined) current.selectAndFocus(target);
  }, []);
  const reason =
    document === null
      ? '설정을 불러오는 중'
      : document.access === 'readOnly'
        ? NEWER_FILE_REASON
        : undefined;
  const target = document?.value.screens.find(screen => screen.id === menu?.id);
  const report = (title: string): void =>
    onProblem?.(warningNotice('screens:row', title));
  const failed = (cause: unknown): void => {
    logFailure(window.llp, 'Could not edit a screen row', cause);
    report(SCREEN_SAVE_FAILED);
  };
  const run = (action: {kind: 'rename' | 'delete'; id: string}): void => {
    const screens = document?.value.screens ?? [];
    const screen = screens.find(value => value.id === action.id);
    if (!screen) return;
    const unavailable =
      reason ??
      (action.kind === 'delete' ? lastOfKind(screens, screen) : undefined);
    if (unavailable !== undefined) {
      report(unavailable);
      return;
    }
    select(screen.id);
    if (action.kind === 'rename') {
      setRenaming(screen.id);
      return;
    }
    const index = rows.findIndex(row => row.id === screen.id);
    const neighbor = rows[index + 1] ?? rows[index - 1];
    if (index < 0 || !neighbor) return;
    const deletion = {
      current: historyFocusRequest(),
      selection: useScreensSelection.getState().selection,
      neighbor: neighbor.id,
    };
    pendingDelete.current = deletion;
    const removal = editor
      .remove(screen.id, revision => {
        history?.record(
          revision,
          {ids: [screen.id], focus: screen.id},
          {ids: [neighbor.id], focus: neighbor.id},
        );
        if (!alive.current) return;
        if (useScreensSelection.getState().selection === deletion.selection) {
          restoreRemovedRow(screen.id);
        }
        if (!history) return;
        onProblem?.(
          settingsDeleteNotice('screen', screen, () => {
            if (history.isLatest(revision)) {
              undoTimeline.replay('undo', onProblem).catch(failed);
            }
          }),
        );
      })
      .finally(() => {
        if (pendingDelete.current === deletion) pendingDelete.current = null;
      })
      .catch(failed);
    if (history) undoTimeline.trackDelete(removal.then(done => done === true));
  };
  const handoff = useMenuHandoff(menu !== null, run);
  const onKey = (id: string, event: KeyboardEvent): void => {
    if (
      menu !== null ||
      renaming !== null ||
      hasModifier(event) ||
      isInTextEntry(event.target) ||
      isComposing(event)
    ) {
      return;
    }
    if (event.key !== 'Delete' && takeRowEnter(event) !== 'rename') {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) {
      run({kind: event.key === 'Delete' ? 'delete' : 'rename', id});
    }
  };
  const renameFor = (id: string): RenameContract | undefined =>
    renaming !== id || reason !== undefined
      ? undefined
      : {
          maxLength: NAME_LIMIT,
          validate: name => {
            const problem = nameProblem(
              name,
              document?.value.screens ?? [],
              id,
            );
            return problem === undefined
              ? undefined
              : SCREEN_NAME_PROBLEMS[problem];
          },
          onCommit: async name => {
            const result = await editor.rename(id, name);
            if (!result.ok) report(SCREEN_NAME_PROBLEMS[result.error]);
            return result.ok && result.value;
          },
          onClose: () => setRenaming(null),
        };
  return {
    restoreRemovedRow,
    open: (id: string, anchor: MenuAnchor): void => {
      select(id);
      setMenu({id, anchor});
    },
    onKey,
    renameFor,
    overlays: (
      <>
        {menu === null || target === undefined ? null : (
          <ScreenContextMenu
            label="화면 메뉴"
            anchor={menu.anchor}
            onClose={() => setMenu(null)}
            actions={{
              reason,
              outputReason:
                window.llp === undefined ? NOT_IN_THIS_WINDOW : undefined,
              deleteReason: lastOfKind(document?.value.screens ?? [], target),
              on: outputs[target.id] === true,
              rename: () => {
                handoff({kind: 'rename', id: target.id});
              },
              remove: () => {
                handoff({kind: 'delete', id: target.id});
              },
              toggle: () => {
                try {
                  sendLive({
                    type: 'output.set',
                    screenId: target.id,
                    on: outputs[target.id] !== true,
                  });
                } catch (cause) {
                  logFailure(
                    window.llp,
                    'Could not toggle a screen output',
                    cause,
                  );
                  report('화면 출력을 변경하지 못했습니다.');
                }
              },
            }}
          />
        )}
      </>
    ),
  };
}
