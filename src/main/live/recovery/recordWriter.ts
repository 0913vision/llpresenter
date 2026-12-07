import type {LiveState} from '@core/schema/live/live';
import type {Result} from '@core/common/result';
import type {ServiceId} from '@core/schema/common/ids';
import {serializeRecoveryRecord} from '@core/schema/app/recoveryRecord';
import type {Logger} from '../../base/log';
import {
  writeFileAtomically,
  type WriteProblem,
} from '../../base/files/atomicWrite';
import type {LiveStore} from '../store';

/** Ordinary edits are throttled; output switches bypass this interval. */
export const RECORD_INTERVAL_MS = 1000;

const RECORD_FORMAT = 'llrecovery';
const RECORD_SCHEMA_VERSION = 1;

interface RecordWriterOptions {
  readonly file: string;
  readonly store: Pick<LiveStore, 'state' | 'subscribe'>;
  /** The open 예배 순서, which the record keeps beside the live state. */
  readonly serviceId: () => ServiceId | null;
  readonly log: Logger;
  readonly onFailureChanged?: (failed: boolean) => void;
  readonly now?: () => number;
  readonly intervalMs?: number;
  readonly write?: (
    file: string,
    text: string,
  ) => Promise<Result<void, WriteProblem>>;
}

/** The state as recovery restores it: audio, 타이머, and clear undo are never saved. */
function recordedState({
  timers,
  lastMacroId,
  slideMove,
  ...state
}: LiveState): LiveState {
  return {
    ...state,
    canUndo: false,
    layers: {...state.layers, audio: null},
  };
}

/**
 * Keeps `live.json` close to the live state: one write right away, then at
 * most one per interval while the state changes, with one write in flight and
 * later changes folded into the next one. A failed write keeps the previous
 * record and is logged once until a write succeeds again. Output switches
 * flush immediately before they become visible.
 */
export class RecoveryRecordWriter {
  private stopFollowing: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> | null = null;
  private pending = false;
  private stopped = false;
  private failing = false;
  private switching = false;
  private lastState: LiveState | null = null;
  private lastServiceId: ServiceId | null = null;

  constructor(private readonly options: RecordWriterOptions) {}

  /** Writes the current state and follows its changes; later calls do nothing. */
  start(): void {
    if (this.stopped || this.stopFollowing !== null) return;
    this.stopFollowing = this.options.store.subscribe(this.schedule);
    this.request();
  }

  /** Stops following the state and drops later writes; a write in flight still finishes. */
  stop(): void {
    this.stopped = true;
    this.pending = false;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.stopFollowing?.();
    this.stopFollowing = null;
  }

  /** Resolves once no write is in flight. */
  async settled(): Promise<void> {
    await this.writing;
  }

  /** Flushes the transition before LiveStore publishes it, behind any older write. */
  async persistOutputs(state: LiveState): Promise<boolean> {
    if (this.stopped) return false;
    this.switching = true;
    this.pending = false;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    await this.writing;
    const saved = this.writeCurrent(state);
    this.writing = saved.then(() => undefined);
    try {
      return await saved;
    } finally {
      this.writing = null;
      this.switching = false;
    }
  }

  private readonly schedule = (): void => {
    if (this.timer !== null || this.stopped) return;
    this.timer = setTimeout(
      this.writeLater,
      this.options.intervalMs ?? RECORD_INTERVAL_MS,
    );
  };

  private readonly writeLater = (): void => {
    this.timer = null;
    this.request();
  };

  private request(): void {
    if (this.stopped || this.switching) return;
    if (this.writing !== null) {
      this.pending = true;
      return;
    }
    this.writing = this.writeCurrent(this.options.store.state)
      .then(() => undefined)
      .finally(() => {
        this.writing = null;
        if (!this.pending) return;
        this.pending = false;
        this.request();
      });
  }

  private async writeCurrent(state: LiveState): Promise<boolean> {
    const {
      file,
      log,
      now = Date.now,
      write = writeFileAtomically,
    } = this.options;
    try {
      const serviceId = this.options.serviceId();
      if (
        !this.failing &&
        state === this.lastState &&
        serviceId === this.lastServiceId
      ) {
        return true;
      }
      const text = serializeRecoveryRecord({
        format: RECORD_FORMAT,
        schemaVersion: RECORD_SCHEMA_VERSION,
        savedAt: new Date(now()).toISOString(),
        serviceId,
        state: recordedState(state),
      });
      if (!text.ok) {
        this.reportFailure(text.error);
        return false;
      }
      const written = await write(file, text.value);
      if (!written.ok) {
        this.reportFailure(written.error);
        return false;
      }
      this.lastState = state;
      this.lastServiceId = serviceId;
      if (this.failing) log.info('the recovery record is written again');
      this.setFailing(false);
      return true;
    } catch (error: unknown) {
      this.reportFailure(error);
      return false;
    }
  }

  private reportFailure(error: unknown): void {
    if (!this.failing) {
      this.options.log.warn('could not write the recovery record', error);
    }
    this.setFailing(true);
  }

  private setFailing(failed: boolean): void {
    if (failed === this.failing) return;
    this.failing = failed;
    this.options.onFailureChanged?.(failed);
  }
}

/** The part of the content store that names the open 예배 순서. */
interface OpenServiceSource {
  readonly openServiceId: string | null;
  storedService(
    id: string,
  ): {readonly data: {readonly id: ServiceId}} | undefined;
}

/** The open 예배 순서 once the content is read; null before that or without one. */
export function openServiceIdOf(
  content: Promise<OpenServiceSource | null>,
  log: Logger,
): () => ServiceId | null {
  let ready: OpenServiceSource | null = null;
  void content.then(
    store => {
      ready = store;
    },
    (error: unknown) =>
      log.error('could not follow the open service for recovery', error),
  );
  return () => {
    const id = ready?.openServiceId ?? null;
    return id === null ? null : (ready?.storedService(id)?.data.id ?? null);
  };
}
