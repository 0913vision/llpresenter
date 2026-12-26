import {logFailure} from '@renderer/platform/logFailure';
import {useLayoutEffect, useRef} from 'react';
import {type Notice, warningNotice} from '@renderer/ui/popups/notices';
import {SCREEN_SAVE_FAILED, ScreenEditor} from './screenEditor';
import type {ScreenChange} from '@core/screens';
import type {MonitorInfo, MonitorList} from '@core/schema/screens/monitors';
import type {LlpApi} from '@contracts/ipc/api';
import type {NewScreen} from './addScreen';
import type {NamedDocument} from '@core/schema/app/settingsDocuments';

const sessions = new WeakMap<LlpApi, ReturnType<typeof createSession>>();

function createSession(api: LlpApi) {
  const reporters = new Set<(notice: Notice) => void>();
  return {
    reporters,
    editor: new ScreenEditor(
      api,
      () =>
        reporters
          .values()
          .next()
          .value?.(warningNotice('screens:save', SCREEN_SAVE_FAILED)),
      notice => reporters.values().next().value?.(notice),
    ),
  };
}

function sessionFor(api: LlpApi) {
  let session = sessions.get(api);
  if (session === undefined) {
    session = createSession(api);
    sessions.set(api, session);
  }
  return session;
}

/** Captures saved assignments when an immutable monitor feed arrives. */
export function adoptScreenMonitors(api: LlpApi, monitors: MonitorList): void {
  sessionFor(api).editor.observeMonitors(monitors);
}

/**
 * Saves changes to the screens through one {@link ScreenEditor}, which keeps
 * the newest revision between saves. A refused save reaches `onProblem` as a
 * notice.
 *
 * @returns Actions that save property changes and monitor assignments.
 */
export function useScreenEditor(
  document: NamedDocument<'screens'> | null,
  onProblem: ((notice: Notice) => void) | undefined,
) {
  const editor = useRef<ScreenEditor | null>(null);
  const api = window.llp;
  useLayoutEffect(() => {
    if (api === undefined) return undefined;
    const session = sessionFor(api);
    const report = (notice: Notice) => onProblem?.(notice);
    if (onProblem !== undefined) session.reporters.add(report);
    editor.current = session.editor;
    return () => {
      session.reporters.delete(report);
      editor.current = null;
    };
  }, [api, onProblem]);
  useLayoutEffect(() => {
    editor.current?.adopt(document);
  });
  const run = (action: (current: ScreenEditor) => Promise<void>): void => {
    if (editor.current === null) return;
    action(editor.current).catch((cause: unknown) => {
      logFailure(window.llp, 'Could not save the screens', cause);
    });
  };
  return {
    add: (input: NewScreen): Promise<boolean> =>
      editor.current?.add(input) ?? Promise.resolve(false),
    rename: (screenId: string, name: string) =>
      editor.current?.rename(screenId, name) ??
      Promise.resolve({ok: true, value: false} as const),
    remove: (
      screenId: string,
      onApplied?: (revision: number) => void,
    ): Promise<boolean> =>
      editor.current?.remove(screenId, onApplied) ?? Promise.resolve(false),
    change: (screenId: string, change: ScreenChange): void =>
      run(current => current.change(screenId, change)),
    assign: (screenId: string, monitor: MonitorInfo): void =>
      run(current => current.assign(screenId, monitor)),
  };
}
