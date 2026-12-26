import type {LlpApi} from '@contracts/ipc/api';
import type {Result} from '@core/common/result';
import type {SettingsDocument} from '@core/schema/app/settingsDocuments';
import type {MonitorInfo, MonitorList} from '@core/schema/screens/monitors';
import type {Screen} from '@core/schema/screens/screens';
import {
  EMPTY_NAME_REASON,
  LONG_NAME_REASON,
} from '@renderer/ui/fields/nameReason';
import {recordMonitorTransfer} from './monitorTransfer';
import type {Notice} from '@renderer/ui/popups/notices';
import {assignScreenMonitor} from './assignScreenMonitor';
import {
  changeScreen,
  lastOfKind,
  nameProblem,
  type NameProblem,
  type ScreenChange,
} from '@core/screens';
import {SettingsDocumentEditor} from './settingsDocumentEditor';
import {addScreen, type NewScreen} from './addScreen';

/** The title of the card of a screen settings change that could not be saved. */
export const SCREEN_SAVE_FAILED = '화면 설정을 저장하지 못했습니다.';

type ScreensDocument = Extract<SettingsDocument, {name: 'screens'}>;
interface AssignmentSnapshot {
  screens: readonly Screen[] | null;
}

/** Where the editor reports a failed save; the window shows it as a notice. */
export type EditProblemReporter = (reason: string) => void;

/**
 * Why a screen can't take a name: a problem of any name, or that the screen is
 * gone.
 */
export type ScreenRenameProblem = NameProblem | 'missing';

/** What a screen's name field says for each problem. */
export const SCREEN_NAME_PROBLEMS: Readonly<
  Record<ScreenRenameProblem, string>
> = {
  empty: EMPTY_NAME_REASON,
  long: LONG_NAME_REASON,
  taken: '같은 이름의 화면이 있습니다. 다른 이름을 입력하십시오.',
  missing: '화면을 찾지 못했습니다. 다른 화면을 선택하십시오.',
};

/**
 * Saves changes to `screens.json` one at a time. Each save starts from the
 * newest revision it knows, which is the one it saved last or the one the
 * window was last given, so quick changes (typing, then a switch) never
 * conflict with each other. A refused save is reported and dropped; the
 * document the window shows is the one main holds.
 */
export class ScreenEditor {
  private readonly documents: SettingsDocumentEditor<ScreensDocument>;
  private readonly monitorSnapshots = new WeakMap<
    MonitorInfo,
    AssignmentSnapshot
  >();
  private initialSnapshot: AssignmentSnapshot | null = {screens: null};

  constructor(
    api: LlpApi,
    report: EditProblemReporter,
    private readonly notify?: (notice: Notice) => void,
  ) {
    this.documents = new SettingsDocumentEditor<ScreensDocument>(api, {
      update: (base, value) => ({
        type: 'settings.update',
        name: 'screens',
        value,
        baseRevision: base.revision,
      }),
      report,
      failureTitle: SCREEN_SAVE_FAILED,
      logMessage: 'Could not save the screens',
    });
  }

  /** Tells the editor the newest document the window has. Older ones are ignored. */
  adopt(document: ScreensDocument | null): void {
    if (document === null) return;
    if (this.initialSnapshot !== null) {
      this.initialSnapshot.screens = document.value.screens;
      this.initialSnapshot = null;
    }
    this.documents.adopt(document);
  }

  /** Records saved assignments for each immutable monitor publication. */
  observeMonitors(monitors: MonitorList): void {
    const base = this.documents.getSnapshot();
    const snapshot =
      base === null ? this.initialSnapshot : {screens: base.value.screens};
    if (snapshot === null) return;
    for (const monitor of monitors) {
      if (!this.monitorSnapshots.has(monitor)) {
        this.monitorSnapshots.set(monitor, snapshot);
      }
    }
  }

  /** Saves the change to one screen; resolves when it is saved or dropped. */
  change(screenId: string, change: ScreenChange): Promise<void> {
    return this.enqueue(screens => changeScreen(screens, screenId, change));
  }

  /** Creates one screen against the newest queued settings revision. */
  add(input: NewScreen): Promise<boolean> {
    const observedScreens =
      input.monitor === undefined
        ? undefined
        : this.observedScreensFor(input.monitor);
    return this.chooseMonitor(screens =>
      addScreen(screens, input, observedScreens),
    );
  }

  /** Validates a row rename against the latest queued names before saving. */
  async rename(
    screenId: string,
    name: string,
  ): Promise<Result<boolean, ScreenRenameProblem>> {
    let problem: ScreenRenameProblem | undefined;
    const saved = await this.documents.change(value => {
      problem = value.screens.some(screen => screen.id === screenId)
        ? nameProblem(name, value.screens, screenId)
        : 'missing';
      if (problem !== undefined) return value;
      if (
        value.screens.find(screen => screen.id === screenId)?.name ===
        name.trim()
      ) {
        return value;
      }
      return {
        ...value,
        screens: changeScreen(value.screens, screenId, {name: name.trim()}),
      };
    }, 'saved');
    return problem === undefined
      ? {ok: true, value: saved}
      : {ok: false, error: problem};
  }

  /**
   * Removes only the targeted screen; main reconciles its output after the
   * save. The last screen of a kind stays, whatever the question said when it
   * was asked.
   */
  remove(
    screenId: string,
    onApplied?: (revision: number) => void,
  ): Promise<boolean> {
    return this.documents.change(
      value => {
        const target = value.screens.find(screen => screen.id === screenId);
        if (
          target === undefined ||
          lastOfKind(value.screens, target) !== undefined
        ) {
          return undefined;
        }
        return {
          ...value,
          screens: value.screens.filter(screen => screen.id !== screenId),
        };
      },
      'applied',
      onApplied,
    );
  }

  /** Assigns a monitor and clears its old assignment in one revision. */
  assign(screenId: string, monitor: MonitorInfo): Promise<void> {
    const observedScreens = this.observedScreensFor(monitor);
    return this.chooseMonitor(screens =>
      assignScreenMonitor({screens, screenId, monitor, observedScreens}),
    ).then(() => undefined);
  }

  private chooseMonitor(
    change: (screens: readonly Screen[]) => readonly Screen[],
  ): Promise<boolean> {
    let before: readonly Screen[];
    let after: readonly Screen[];
    return this.documents.change(
      value => {
        before = value.screens;
        after = change(before);
        return before === after ? value : {...value, screens: after};
      },
      'applied',
      () => {
        if (this.notify !== undefined) {
          recordMonitorTransfer(this.documents, {before, after}, this.notify);
        }
      },
    );
  }

  private observedScreensFor(
    monitor: MonitorInfo,
  ): readonly Screen[] | undefined {
    return (
      this.monitorSnapshots.get(monitor)?.screens ??
      this.documents.getSnapshot()?.value.screens
    );
  }

  private enqueue(
    change: (screens: readonly Screen[]) => readonly Screen[],
  ): Promise<void> {
    return this.documents
      .change(value => {
        const screens = change(value.screens);
        return screens === value.screens ? value : {...value, screens};
      })
      .then(() => undefined);
  }
}
