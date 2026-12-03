import {UPDATE_RETRY_REASON} from '@core/app';
import type {
  UpdateAction,
  UpdateSnapshot,
  UpdateStatus,
} from '@core/schema/app/update';
import type {Logger} from '../base/log';
import type {UpdaterPort} from './port';

interface UpdateOptions {
  readonly updater: UpdaterPort | null;
  readonly version: string;
  readonly outputsOn: () => boolean;
  readonly changed: (snapshot: UpdateSnapshot) => void;
  readonly installAfterShutdown: (
    install: () => Promise<void>,
    version: string,
    onHandoff: () => void,
  ) => Promise<boolean>;
  readonly log: Logger;
}

/** Network details stay in the log; operators get a short actionable reason. */
export function updateErrorReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/ENOTFOUND|ENET|ECONN|ETIMEDOUT|net::|network|offline/iu.test(message)) {
    return UPDATE_RETRY_REASON;
  }
  if (/404|No published|No releases|latest.yml/iu.test(message)) {
    return '업데이트 정보를 찾지 못했습니다.';
  }
  if (/ENOSPC|disk space/iu.test(message)) {
    return '저장 공간이 부족합니다. 공간을 확보한 뒤 다시 시도하십시오.';
  }
  if (/sha512|checksum|signature/iu.test(message)) {
    return '설치 파일을 확인하지 못했습니다. 다시 내려받으십시오.';
  }
  if (/EACCES|EPERM|permission/iu.test(message)) {
    return '업데이트 파일을 저장할 권한이 없습니다.';
  }
  return UPDATE_RETRY_REASON;
}

/** Owns one check/download and one deferred question, never an unbounded queue. */
export class UpdateController {
  private status: UpdateStatus = {kind: 'idle'};
  private revision = 0;
  private visible = false;
  private busy = false;
  private manual = false;
  private launched = false;
  private disposed = false;
  private lastOutputsOn: boolean;
  private retry: {stage: 'check' | 'download' | 'install'; version?: string} = {
    stage: 'check',
  };

  constructor(private readonly options: UpdateOptions) {
    this.lastOutputsOn = options.outputsOn();
  }

  get(): UpdateSnapshot {
    return {
      revision: this.revision,
      status: this.status,
      visible: this.visible,
      outputsOn: this.options.outputsOn(),
      busy: this.busy,
      notice: !this.manual,
    };
  }

  launch(): void {
    if (this.launched || this.disposed) return;
    this.launched = true;
    if (this.status.kind === 'idle') {
      this.check(false).catch((error: unknown) => this.failed(error));
    }
  }

  async check(manual = true): Promise<void> {
    if (this.disposed) return;
    if (
      ['checking', 'downloading', 'installing', 'restarting'].includes(
        this.status.kind,
      )
    ) {
      if (manual) {
        this.manual = true;
        this.visible = true;
        this.busy = true;
        this.publish();
      }
      return;
    }
    const updater = this.options.updater;
    this.manual = manual;
    if (updater === null) {
      if (manual) this.set({kind: 'unsupported'}, true);
      return;
    }
    this.set({kind: 'checking'}, manual);
    try {
      const version = await updater.check();
      if (this.isDisposed()) return;
      if (version === null) {
        this.set({kind: 'latest', version: this.options.version}, this.manual);
      } else {
        this.set({kind: 'available', version}, true);
      }
    } catch (error) {
      this.failed(error);
    }
  }

  /** Follows a button of the update notice, if it still fits what is shown. */
  act(request: UpdateAction): void {
    if (this.disposed || request.revision !== this.revision) return;
    switch (request.action) {
      case 'later':
      case 'dismiss':
        this.hide();
        return;
      case 'retry':
        this.retryFailed();
        return;
      case 'download':
        this.downloadShown();
        return;
      case 'install':
        this.installDownloaded();
        return;
    }
  }

  private hide(): void {
    this.visible = false;
    this.busy = false;
    this.publish();
  }

  /** Does again the step that failed: the download, the install or the check. */
  private retryFailed(): void {
    if (!this.manual || !this.visible || this.status.kind !== 'error') return;
    const {stage, version} = this.retry;
    const step =
      stage === 'download' && version !== undefined
        ? this.download(version)
        : stage === 'install' && version !== undefined
          ? this.install(version)
          : this.check();
    step.catch((error: unknown) => this.failed(error));
  }

  /** Downloads the update the notice offers; from then on the operator leads. */
  private downloadShown(): void {
    if (!this.visible || this.status.kind !== 'available') return;
    this.manual = true;
    this.download(this.status.version).catch((error: unknown) =>
      this.failed(error),
    );
  }

  /** Installs the update the operator downloaded. */
  private installDownloaded(): void {
    if (!this.manual || !this.visible || this.status.kind !== 'downloaded') {
      return;
    }
    this.install(this.status.version).catch((error: unknown) =>
      this.failed(error),
    );
  }

  outputsChanged(): void {
    const on = this.options.outputsOn();
    if (on === this.lastOutputsOn || this.disposed) return;
    this.lastOutputsOn = on;
    this.publish();
  }

  dispose(): void {
    this.disposed = true;
    this.options.updater?.dispose();
  }

  private isDisposed(): boolean {
    return this.disposed;
  }

  private async download(version: string): Promise<void> {
    this.set({kind: 'downloading', version, percent: 0}, this.manual);
    try {
      await this.options.updater?.download(percent => {
        if (
          this.disposed ||
          this.status.kind !== 'downloading' ||
          this.status.percent === percent
        ) {
          return;
        }
        this.set({kind: 'downloading', version, percent}, this.visible);
      });
      if (!this.disposed) {
        this.set({kind: 'downloaded', version}, true);
      }
    } catch (error) {
      this.failed(error);
    }
  }

  private async install(version: string): Promise<void> {
    this.set({kind: 'installing', version}, true);
    try {
      const accepted = await this.options.installAfterShutdown(
        () => {
          if (this.options.updater === null) {
            return Promise.reject(new Error('Updater unavailable'));
          }
          return this.options.updater.install();
        },
        version,
        () => this.set({kind: 'restarting', version}, true),
      );
      if (!accepted && !this.disposed) {
        this.set({kind: 'downloaded', version}, true);
      }
    } catch (error) {
      this.failed(error);
    }
  }

  private failed(error: unknown): void {
    this.options.log.warn('Could not complete update operation', error);
    if (!this.disposed) {
      const status = this.status;
      const stage =
        status.kind === 'downloading'
          ? 'download'
          : status.kind === 'installing' || status.kind === 'restarting'
            ? 'install'
            : 'check';
      const version =
        'version' in status && stage !== 'check' ? status.version : undefined;
      this.retry = {stage, ...(version === undefined ? {} : {version})};
      this.set(
        {
          kind: 'error',
          stage,
          ...(version === undefined ? {} : {version}),
          reason: updateErrorReason(error),
        },
        this.manual,
      );
    }
  }

  private set(status: UpdateStatus, visible: boolean): void {
    this.status = status;
    this.visible = visible;
    this.busy = false;
    if (status.kind !== 'downloading') {
      this.options.log.info('Update state', status.kind);
    }
    this.publish();
  }

  private publish(): void {
    this.revision += 1;
    this.options.changed(this.get());
  }
}
