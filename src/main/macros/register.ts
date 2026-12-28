import {setImmediate} from 'node:timers/promises';
import type {MediaList} from '@core/schema/media/mediaList';
import type {SettingsReader} from '@core/schema/app/settingsReader';
import {dispatchLogged, type LiveStore} from '../live/store';
import type {Logger} from '../base/log';
import {MacroRunner, type MacroRunnerOptions} from './runner';
import type {MacroPlan} from './types';

/**
 * The 매크로 runtime after registering. `ready` resolves once it is connected,
 * `lastRun` is the plan of the latest run (`null` before one), `startFresh`
 * runs the 매크로 that run on startup, and `dispose` disconnects it.
 */
export interface MacroRegistration {
  readonly ready: Promise<void>;
  readonly lastRun: MacroPlan | null;
  readonly startFresh: () => Promise<void>;
  readonly dispose: () => void;
}

/** The parts of the data store that macros read. */
interface MacroData {
  readonly settings: Promise<SettingsReader | null>;
  readonly media: Promise<{get(): {readonly value: MediaList}} | null>;
}

interface RegisterMacrosOptions {
  readonly store: Pick<LiveStore, 'handles' | 'dispatch' | 'connectMacros'>;
  readonly data: MacroData;
  readonly log: Logger;
  readonly report?: MacroRunnerOptions['report'];
  readonly launch?: 'normal' | 'restore';
}

/** Connects after data is ready; O8 registers with restore mode and calls startFresh after that choice. */
export function registerMacros({
  store,
  data,
  log,
  launch = 'normal',
  report,
}: RegisterMacrosOptions): MacroRegistration {
  let disposed = false;
  let release: (() => void) | undefined;
  let runner: MacroRunner | null = null;
  let starting: Promise<void> | null = null;
  const isDisposed = (): boolean => disposed;
  let startupDispatch = false;
  let reportedAtStartup = false;
  const runStartup = async (): Promise<void> => {
    if (isDisposed()) return;
    if (runner === null) throw new Error('Macro runtime is unavailable');
    reportedAtStartup = false;
    for (const macroId of runner.startupIds()) {
      if (isDisposed()) return;
      startupDispatch = true;
      try {
        dispatchLogged(store, {type: 'macro.run', macroId}, log);
      } finally {
        startupDispatch = false;
      }
      await setImmediate();
    }
  };
  const startup = (): Promise<void> => {
    starting ??= runStartup().finally(() => {
      starting = null;
    });
    return starting;
  };
  const ready = Promise.all([data.settings, data.media])
    .then(async ([settings, media]) => {
      if (disposed) return;
      if (settings === null || media === null) {
        throw new Error('Macro data is unavailable');
      }
      runner = new MacroRunner({
        settings,
        media: () => media.get().value,
        supports: type => store.handles(type),
        report: problem => {
          if (startupDispatch) {
            if (reportedAtStartup) return;
            reportedAtStartup = true;
          }
          report?.(problem);
        },
        log,
      });
      release = store.connectMacros(runner);
      if (launch === 'normal') await startup();
    })
    .catch((error: unknown) =>
      log.error('could not connect macro execution', error),
    );
  return {
    ready,
    get lastRun() {
      return runner?.lastRun ?? null;
    },
    startFresh: async () => {
      await ready;
      await startup();
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      release?.();
      release = undefined;
      runner = null;
    },
  };
}
