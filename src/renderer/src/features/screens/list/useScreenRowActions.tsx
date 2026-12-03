import {logFailure} from '@renderer/platform/logFailure';
import {
  NOT_IN_THIS_WINDOW,
  NEWER_FILE_REASON,
} from '@renderer/platform/problemReasons';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {useState} from 'react';
import {deleteSelection} from '@renderer/ui/lists/selection/deleteSelection';
import {sendLive, useOutputs} from '@renderer/session/live';
import {type Notice, warningNotice} from '@renderer/ui/popups/notices';
import {useScreensSelection} from '../selection';
import {useScreenEditor} from '../useScreenEditor';
import {SCREEN_NAME_PROBLEMS, SCREEN_SAVE_FAILED} from '../screenEditor';
import {lastOfKind, nameProblem} from '@core/screens';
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
    onDeleted,
    focusList,
  }: {onDeleted: (revision: number) => void; focusList: () => void},
) {
  const editor = useScreenEditor(document, onProblem);
  const outputs = useOutputs();
  const [menu, setMenu] = useState<{id: string; anchor: MenuAnchor} | null>(
    null,
  );
  const [renaming, setRenaming] = useState<string | null>(null);
  const select = useScreensSelection(view => view.select);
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
  const handoff = useMenuHandoff<{kind: 'rename' | 'delete'; id: string}>(
    menu !== null,
    action => {
      if (action.kind === 'rename') {
        select(action.id);
        setRenaming(action.id);
      } else {
        const screen = document?.value.screens.find(
          value => value.id === action.id,
        );
        deleteSelection(
          screen ? 1 : 0,
          () =>
            reason === undefined &&
            screen !== undefined &&
            lastOfKind(document?.value.screens ?? [], screen) === undefined,
          () => {
            focusList();
            editor.remove(action.id, onDeleted).catch(failed);
          },
        );
      }
    },
  );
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
    open: (id: string, anchor: MenuAnchor): void => {
      select(id);
      setMenu({id, anchor});
    },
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
