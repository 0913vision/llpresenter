import type {SettingsReader} from '@core/schema/app/settingsReader';
import {
  type LiveCommand,
  type LiveInput,
  type SingleLiveCommand,
  MAX_LIVE_BATCH_COMMANDS,
} from '@core/schema/live/liveCommand';
import {randomUUID} from 'node:crypto';
import {createMessageId, type MediaId} from '@core/schema/common/ids';
import {
  macroDroppedProblem,
  type AppProblem,
} from '@core/schema/app/appProblem';
import type {LiveState} from '@core/schema/live/live';
import type {Logger} from '../base/log';
import type {MediaList} from '@core/schema/media/mediaList';
import {backgroundProgress} from '@core/media';
import type {MediaProgress} from '@core/schema/media/mediaProgress';
import {SYSTEM_CLOCK, type LiveClock} from './clock';
import type {SliceRegistry, SkippedLiveCommand} from './registry/sliceRegistry';
import type {
  MacroCommandPort,
  MonitorNumbersPort,
  ScreenSettingsPort,
  SliceInputs,
} from './slice';
import {initialHistory, type LiveHistory} from './history';
import {liveSlices} from './registry/slices';
import {logLiveChange} from './changeLog';

/** Hears each new live state. */
export type LiveListener = (state: LiveState) => void;
/** Hears the commands that a dispatch admitted. */
export type LiveCommandListener = (
  commands: readonly SingleLiveCommand[],
) => void;

/** Hears a problem that the live store reports. */
export type ProblemListener = (problem: AppProblem) => void;

const MAX_WAITING_COMMANDS = 32;

type PersistOutputs = (state: LiveState) => Promise<boolean>;

/**
 * The single source of truth for the live state. It doesn't depend on
 * Electron; the IPC layer subscribes to it to reach the windows.
 */
export class LiveStore {
  private history: LiveHistory;
  private themes: SliceInputs['themes'];
  private readonly listeners = new Set<LiveListener>();
  private readonly commandListeners = new Set<LiveCommandListener>();
  private readonly problemListeners = new Set<ProblemListener>();
  private settings: SettingsReader | undefined;
  private screenSettings: ScreenSettingsPort | undefined;
  private monitorNumbers: MonitorNumbersPort | undefined;
  private macros: MacroCommandPort | undefined;
  private audioMedia: (() => MediaList) | undefined;
  private isMissingMedia: ((mediaId: MediaId) => boolean) | undefined;
  private readonly readClock: () => Pick<SliceInputs, 'now' | 'timerNow'>;
  private persistOutputs: PersistOutputs | undefined;
  private changeLog: Pick<Logger, 'info' | 'error'> | undefined;
  private committing: Promise<void> | null = null;
  private readonly waiting: Array<() => void> = [];

  /**
   * Starts from the initial state.
   *
   * @param clock - The clocks that stamp commands; a single function serves as
   * both, as tests pass a fixed one.
   */
  constructor(
    initial?: LiveState,
    clock: LiveClock | (() => number) = SYSTEM_CLOCK,
    private readonly slices: SliceRegistry = liveSlices,
  ) {
    this.history = initialHistory(initial ?? slices.initialState());
    this.readClock =
      typeof clock === 'function'
        ? () => {
            const now = clock();
            return {now, timerNow: now};
          }
        : () => ({now: clock.wall(), timerNow: clock.timer()});
  }

  get state(): LiveState {
    return this.history.state;
  }

  /** Records changes from the time they are committed to the live state. */
  connectChangeLog(log: Pick<Logger, 'info' | 'error'>): void {
    this.changeLog = log;
  }

  /** Keeps output switches unpublished until their recovery state is durable. */
  connectOutputPersistence(persist: PersistOutputs): () => void {
    this.persistOutputs = persist;
    return () => {
      if (this.persistOutputs === persist) this.persistOutputs = undefined;
    };
  }

  /** Waits for admitted output switches and commands queued behind them. */
  async settled(): Promise<void> {
    while (this.committing !== null) await this.committing;
  }

  mediaProgress(): MediaProgress | null {
    return backgroundProgress(
      this.state.layers.media,
      this.audioMedia?.().items ?? [],
      this.readClock().now,
    );
  }

  connectThemes(themes: NonNullable<SliceInputs['themes']>): () => void {
    this.themes = themes;
    return () => {
      if (this.themes === themes) this.themes = undefined;
    };
  }

  connectAudioMedia(read: () => MediaList): () => void {
    this.audioMedia = read;
    return () => {
      if (this.audioMedia === read) this.audioMedia = undefined;
    };
  }

  /** Whether a media item's file can't be found now, as far as it is known. */
  isMediaMissing(mediaId: MediaId): boolean {
    return this.isMissingMedia?.(mediaId) ?? false;
  }

  /** Follows which media files can't be found, so a slide never shows one. */
  connectMissingMedia(isMissing: (mediaId: MediaId) => boolean): () => void {
    this.isMissingMedia = isMissing;
    return () => {
      if (this.isMissingMedia === isMissing) this.isMissingMedia = undefined;
    };
  }

  /** The 타이머 clock that stamps 타이머 runs, for windows to read them. */
  timerNow(): number {
    const {now, timerNow = now} = this.readClock();
    return timerNow;
  }

  get listenerCount(): number {
    return this.listeners.size;
  }

  handles(type: string): boolean {
    return this.slices.handles(type);
  }

  /** Attaches current main-process settings; the returned release is identity-safe. */
  connectSettings(settings: SettingsReader): () => void {
    this.settings = settings;
    return () => {
      if (this.settings === settings) this.settings = undefined;
    };
  }

  /** Attaches the monitor number windows; the returned release is identity-safe. */
  connectMonitorNumbers(monitorNumbers: MonitorNumbersPort): () => void {
    this.monitorNumbers = monitorNumbers;
    return () => {
      if (this.monitorNumbers === monitorNumbers) {
        this.monitorNumbers = undefined;
      }
    };
  }

  /** Attaches the saved output screens; disposal releases only this connection. */
  connectScreenSettings(screenSettings: ScreenSettingsPort): () => void {
    this.screenSettings = screenSettings;
    return () => {
      if (this.screenSettings === screenSettings) {
        this.screenSettings = undefined;
      }
    };
  }

  /** Attaches data-backed macro execution; disposal releases only this connection. */
  connectMacros(macros: MacroCommandPort): () => void {
    this.macros = macros;
    return () => {
      if (this.macros === macros) this.macros = undefined;
    };
  }

  /**
   * Applies a command and notifies listeners when the state changed.
   *
   * @param onListenerError - Receives errors thrown by listeners, which never
   * reach other listeners or the state.
   * @param onSkipped - Receives one diagnostic per unsupported or failed command,
   * and last the one for a dropped dispatch. Each 매크로 that a dropped
   * dispatch ran then goes to the problem listeners.
   * @returns Whether state changed or a command was admitted behind a durable switch.
   */
  dispatch(
    command: LiveCommand,
    onListenerError?: (error: unknown) => void,
    onSkipped?: (problem: SkippedLiveCommand) => void,
  ): boolean {
    const result = this.dispatchResult(command, onListenerError, onSkipped);
    if (typeof result === 'boolean') return result;
    void result.catch(() => undefined);
    return true;
  }

  /** Resolves after publication; rejects if the durable output write fails. */
  async dispatchCommitted(
    command: LiveCommand,
    onListenerError?: (error: unknown) => void,
    onSkipped?: (problem: SkippedLiveCommand) => void,
  ): Promise<boolean> {
    return this.dispatchResult(command, onListenerError, onSkipped);
  }

  private dispatchResult(
    command: LiveCommand,
    onListenerError?: (error: unknown) => void,
    onSkipped?: (problem: SkippedLiveCommand) => void,
  ): boolean | Promise<boolean> {
    if (this.committing !== null) {
      return this.afterOutputSwitch(command, onListenerError, onSkipped);
    }
    const commands: SingleLiveCommand[] = [];
    const {history: next, skipped} = this.slices.run(
      this.history,
      command,
      this.sliceInputs(executed => commands.push(executed)),
    );
    const changed = next !== this.history;
    const {input} = command;
    for (const problem of skipped) {
      try {
        onSkipped?.(problem);
      } catch (error) {
        onListenerError?.(error);
      }
    }
    this.reportDroppedMacros(skipped, onListenerError);
    if (
      changed &&
      this.persistOutputs !== undefined &&
      outputsChanged(this.state, next.state)
    ) {
      return this.commitOutputSwitch(this.persistOutputs, {
        next,
        commands,
        input,
        onListenerError,
      });
    }
    this.publish({next, commands, input, onListenerError});
    return changed;
  }

  /**
   * Runs a command once the output switch being saved is written, so it
   * sees the state that switch made. Too many waiting are refused.
   */
  private afterOutputSwitch(
    command: LiveCommand,
    onListenerError?: (error: unknown) => void,
    onSkipped?: (problem: SkippedLiveCommand) => void,
  ): boolean | Promise<boolean> {
    if (this.waiting.length >= MAX_WAITING_COMMANDS) {
      onListenerError?.(
        new Error('Too many commands waiting for an output switch'),
      );
      return false;
    }
    return new Promise((resolve, reject) => {
      this.waiting.push(() => {
        try {
          resolve(this.dispatchResult(command, onListenerError, onSkipped));
        } catch (error: unknown) {
          const failure =
            error instanceof Error
              ? error
              : new Error('Queued live command failed', {cause: error});
          // NOTE(0913vision): dispatch() drops the promise, so the failure is
          // reported here as a save failure is, or it would vanish.
          onListenerError?.(failure);
          reject(failure);
        }
      });
    });
  }

  /** What the slices read while they run a command. */
  private sliceInputs(
    onCommand: (command: SingleLiveCommand) => void,
  ): SliceInputs {
    return {
      onCommand,
      ...(this.themes === undefined ? {} : {themes: this.themes}),
      ...this.readClock(),
      ...(this.audioMedia === undefined ? {} : {audioMedia: this.audioMedia}),
      ...(this.isMissingMedia === undefined
        ? {}
        : {isMissingMedia: this.isMissingMedia}),
      ...(this.settings === undefined ? {} : {settings: this.settings}),
      ...(this.macros === undefined ? {} : {macros: this.macros}),
      nextMessageId: () => createMessageId(randomUUID()),
      ...(this.screenSettings === undefined
        ? {}
        : {screenSettings: this.screenSettings}),
      ...(this.monitorNumbers === undefined
        ? {}
        : {monitorNumbers: this.monitorNumbers}),
    };
  }

  /**
   * A command that turns an output on or off is published only once the
   * switch is saved; commands that come meanwhile wait for it.
   *
   * @returns Whether it was saved; rejects when it was not.
   */
  private commitOutputSwitch(
    persist: PersistOutputs,
    publication: LivePublication,
  ): Promise<boolean> {
    const result = persist(publication.next.state)
      .then(saved => {
        if (!saved) throw new Error('Could not save the output switch');
        this.publish(publication);
        return true;
      })
      .catch((error: unknown) => {
        publication.onListenerError?.(error);
        throw error;
      });
    this.committing = result
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        this.committing = null;
        this.drainWaiting();
      });
    return result;
  }

  private drainWaiting(): void {
    while (this.committing === null && this.waiting.length > 0) {
      this.waiting.shift()?.();
    }
  }

  private publish({
    next,
    commands,
    input,
    onListenerError,
  }: LivePublication): void {
    const changed = next !== this.history;
    const before = this.state;
    this.history = next;
    if (changed && this.changeLog !== undefined && before !== next.state) {
      try {
        logLiveChange(this.changeLog, {
          before,
          after: next.state,
          commands,
          input,
          settings: this.settings,
        });
      } catch (error) {
        this.changeLog.error('could not log the live change', error);
      }
    }
    if (changed) this.notify(next.state, onListenerError);
    for (const listener of this.commandListeners) {
      try {
        listener(commands);
      } catch (error) {
        onListenerError?.(error);
      }
    }
  }

  subscribe(listener: LiveListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Observes admitted commands and macro children after their dispatch completes. */
  subscribeCommands(listener: LiveCommandListener): () => void {
    this.commandListeners.add(listener);
    return () => {
      this.commandListeners.delete(listener);
    };
  }

  /** Calls the listener for each problem a dispatch reports to the windows. */
  subscribeProblems(listener: ProblemListener): () => void {
    this.problemListeners.add(listener);
    return () => {
      this.problemListeners.delete(listener);
    };
  }

  private reportDroppedMacros(
    skipped: readonly SkippedLiveCommand[],
    onListenerError?: (error: unknown) => void,
  ): void {
    for (const problem of skipped) {
      if (problem.reason !== 'dropped') continue;
      for (const {macroId, name} of problem.macros) {
        this.notifyProblem(macroDroppedProblem(macroId, name), onListenerError);
      }
    }
  }

  private notifyProblem(
    problem: AppProblem,
    onListenerError?: (error: unknown) => void,
  ): void {
    for (const listener of this.problemListeners) {
      try {
        listener(problem);
      } catch (error) {
        onListenerError?.(error);
      }
    }
  }

  private notify(
    state: LiveState,
    onListenerError?: (error: unknown) => void,
  ): void {
    for (const listener of this.listeners) {
      try {
        listener(state);
      } catch (error) {
        onListenerError?.(error);
      }
    }
  }
}

interface LivePublication {
  readonly next: LiveHistory;
  readonly commands: readonly SingleLiveCommand[];
  readonly input: LiveInput | undefined;
  readonly onListenerError: ((error: unknown) => void) | undefined;
}

function outputsChanged(before: LiveState, after: LiveState): boolean {
  return [
    ...new Set([...Object.keys(before.outputs), ...Object.keys(after.outputs)]),
  ].some(id => Boolean(before.outputs[id]) !== Boolean(after.outputs[id]));
}

/**
 * Rejects unhandled commands and logs every listener that throws.
 *
 * @returns The dispatcher's admission or awaited commit result.
 */
export function dispatchLogged<T extends boolean | Promise<boolean>>(
  store: Pick<LiveStore, 'handles'> & {
    dispatch: (...args: Parameters<LiveStore['dispatch']>) => T;
  },
  command: LiveCommand,
  log: Logger,
): T | false {
  if (!store.handles(command.type)) {
    log.warn('unhandled live command', {type: command.type});
    return false;
  }
  return store.dispatch(
    command,
    error => log.error('live state listener failed', error),
    problem => {
      if (problem.reason === 'unhandled') {
        log.warn('unhandled live command', {type: problem.type});
      } else if (problem.reason === 'missing-target') {
        log.warn('skipped live command', {
          type: problem.type,
          reason: problem.reason,
          target: problem.error.target,
        });
      } else if (problem.reason === 'invalid-overlay') {
        log.warn('skipped live command', {
          type: problem.type,
          reason: problem.reason,
          error: problem.error,
        });
      } else if (problem.reason === 'dropped') {
        log.warn('dropped live dispatch', {
          type: problem.type,
          error: problem.error,
          macroIds: problem.macros.map(({macroId}) => macroId),
        });
      } else {
        log.error('live command failed', {
          type: problem.type,
          error: problem.error,
        });
      }
    },
  );
}

/**
 * Applies commands in order, in as few bounded transactions as the batch limit
 * allows.
 *
 * @returns Whether any transaction changed the state.
 */
export function dispatchBatched(
  store: Pick<LiveStore, 'handles' | 'dispatch'>,
  commands: readonly SingleLiveCommand[],
  log: Logger,
): boolean {
  let changed = false;
  for (
    let start = 0;
    start < commands.length;
    start += MAX_LIVE_BATCH_COMMANDS
  ) {
    const batch = commands.slice(start, start + MAX_LIVE_BATCH_COMMANDS);
    const batchChanged = dispatchLogged(
      store,
      {type: 'live.batch', commands: batch},
      log,
    );
    changed ||= batchChanged;
  }
  return changed;
}

/** Waits for each batch's publication and stops on a failed durable write. */
export async function dispatchBatchedCommitted(
  store: Pick<LiveStore, 'handles' | 'dispatchCommitted'>,
  commands: readonly SingleLiveCommand[],
  log: Logger,
): Promise<boolean> {
  const committed = {
    handles: (type: string) => store.handles(type),
    dispatch: store.dispatchCommitted.bind(store),
  };
  let changed = false;
  for (
    let start = 0;
    start < commands.length;
    start += MAX_LIVE_BATCH_COMMANDS
  ) {
    const batchChanged = await dispatchLogged(
      committed,
      {
        type: 'live.batch',
        commands: commands.slice(start, start + MAX_LIVE_BATCH_COMMANDS),
      },
      log,
    );
    changed ||= batchChanged;
  }
  return changed;
}
