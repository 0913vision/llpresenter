import {
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import {ThemeLeaveGuard} from '@renderer/features/screens/themes/saving/themeLeaveGuard';
import {closePrepEditor, usePrepTarget} from '@renderer/session/prepTarget';
import {WorkspaceSelections} from '@renderer/session/show/workspaceSelections';
import type {Workspace as WorkspaceId} from '@renderer/platform/WorkspaceNavigation';
import {useShow} from '@renderer/session/show/showStore';
import {openItem} from '@renderer/session/show/show';
import {
  attachWorkspaceNavigation,
  pushPlace,
  workspaceJump,
  type NavigationPlace,
} from '@renderer/session/navigationHistory';
import {closeSongDraft, useSongDraft} from '@renderer/features/songs/draft';
import {isUnsaved} from '@renderer/features/songs/songDraftModel';
import {capturePlace} from './navigationPlaces';
import {useNavigationBack} from './useNavigationBack';

/**
 * Which workspace the window shows, and the switch between them. Every
 * workspace stays built, so a switch only hides one and shows another, in the
 * same frame. A plain switch to 라이브러리 closes a saved song, while an
 * unsaved song and an item open in 준비 stay open. Only a theme changed in 테마 is asked about first. A
 * request to open something in 준비 or 라이브러리 moves there.
 */
export function useWorkspaceSwitch(api: LlpApi | undefined) {
  const [workspace, setWorkspace] = useState<WorkspaceId>('show');
  const active = useRef<WorkspaceId>('show');
  const [history, setHistory] = useState<readonly NavigationPlace[]>([]);
  const requestedItem = useShow(view => view.openItemId);
  const orderEntry = useShow(view => view.orderEntry);
  const previousEntry = useRef(orderEntry);
  const [orderFocus, setOrderFocus] = useState<number>();
  const prepTarget = usePrepTarget(view => view.target);
  const shownFrame = useMemo(
    () => ({workspace, item: requestedItem, prep: prepTarget}),
    [workspace, requestedItem, prepTarget],
  );
  const [savedPrepItem, setSavedPrepItem] = useState<string | null>(null);
  const [workspaceSelections] = useState(() => new WorkspaceSelections());
  const [themeLeave] = useState(() => new ThemeLeaveGuard());

  const activate = (next: WorkspaceId): void => {
    if (active.current === 'prep' && next !== 'prep') {
      setSavedPrepItem(useShow.getState().openItemId);
    }
    workspaceSelections.activate(next);
    active.current = next;
    setWorkspace(next);
  };
  const beforeLeave = (next: WorkspaceId, proceed: () => void): void => {
    if (active.current === 'screens' && next !== 'screens') {
      themeLeave.leave(proceed);
    } else proceed();
  };

  const showOrder = useEffectEvent(() => {
    // NOTE(0913vision): Only prep has an add control and selectable section headings.
    const first = useShow.getState().rows[0];
    if (active.current === 'show' && useShow.getState().openItemId !== null) {
      setOrderFocus(orderEntry);
      return;
    }
    beforeLeave('prep', () => {
      activate('prep');
      if (
        first &&
        (first.kind === 'header' || useShow.getState().openItemId === null)
      ) {
        openItem(first.id);
      }
      closePrepEditor();
      usePrepTarget.setState({preview: null});
      setOrderFocus(orderEntry);
    });
  });
  useLayoutEffect(() => {
    if (previousEntry.current === orderEntry) return;
    previousEntry.current = orderEntry;
    showOrder();
  }, [orderEntry]);

  useLayoutEffect(() =>
    attachWorkspaceNavigation((next, apply, guard) => {
      const origin = capturePlace(active.current);
      const commit = (): void => {
        activate(next);
        apply();
        const destination = capturePlace(next);
        setHistory(previous => pushPlace(previous, origin, destination));
      };
      beforeLeave(next, () => {
        if (guard === undefined) commit();
        else guard(commit);
      });
    }),
  );

  const back = useNavigationBack({
    api,
    history,
    beforeLeave: (next, proceed) => {
      if (active.current === 'screens' && next === 'screens') {
        themeLeave.leave(proceed);
      } else beforeLeave(next, proceed);
    },
    consume: setHistory,
    restore: (place, apply) => {
      activate(place.workspace);
      apply();
    },
  });

  return {
    /** The workspace asked for last. */
    workspace,
    /** What the window draws now: a workspace, its item, its 준비 target. */
    shownFrame,
    /** The item 준비 had open when it was left, to show again. */
    savedPrepItem,
    themeLeave,
    orderFocus,
    switchTo: (next: WorkspaceId) => {
      if (active.current === next) return;
      workspaceJump(next, () => {
        const {draft} = useSongDraft.getState();
        if (next === 'library' && draft !== null && !isUnsaved(draft)) {
          closeSongDraft();
        }
      });
    },
    ...back,
  };
}
