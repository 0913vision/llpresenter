import type {PluginEntry} from '@core/schema/plugins/state';
import type {PluginUiMessage} from '@core/schema/plugins/uiMessage';
import type {Logger} from '../base/log';
import {PluginInstance} from './instance';
import type {PluginProcess} from './process';
import type {PluginFolder} from './scan';
import type {PluginData} from './storage';

/** Dependencies for folder discovery and instance creation. */
export interface PluginInventoryOptions {
  readonly scan: () => Promise<PluginFolder[]>;
  readonly data: (id: string) => PluginData;
  readonly launch: (id: string) => PluginProcess;
  readonly appVersion: string;
  readonly log: Pick<Logger, 'info' | 'warn' | 'error'>;
  readonly changed: () => void;
  readonly deliver: (key: number, message: PluginUiMessage) => void;
  readonly removing: (key: number) => void;
  readonly starting: (key: number) => void;
}

interface Entry {
  readonly key: number;
  folder: PluginFolder;
  readonly data?: PluginData;
  enabled: boolean;
  settingsProblem?: string;
  instance?: PluginInstance;
}

/** Reconciles discovered folders and persisted on/off choices with running instances. */
export class PluginInventory {
  private entries = new Map<number, Entry>();
  private readonly stopping = new Set<Promise<void>>();
  private nextKey = 0;
  private phase: 'waiting' | 'open' | 'closed' = 'waiting';
  private queue = Promise.resolve();

  constructor(private readonly options: PluginInventoryOptions) {}

  /** Makes discovery and startup available once the app has launched. */
  initialize(): Promise<void> {
    if (this.phase !== 'waiting') return Promise.resolve();
    this.phase = 'open';
    return this.refresh();
  }

  /** Returns one display entry per discovered folder. */
  list(): PluginEntry[] {
    return Array.from(this.entries.values(), describe);
  }

  /** Finds the current instance selected by a renderer key. */
  instance(key: number): PluginInstance | undefined {
    return this.entries.get(key)?.instance;
  }

  folderFor(id: string): string | undefined {
    return this.entries
      .values()
      .find(entry => !entry.folder.reason && entry.folder.manifest?.id === id)
      ?.folder.folder;
  }

  pageFor(key: number) {
    const entry = this.entries.get(key);
    const manifest = entry?.folder.manifest;
    return entry?.folder.reason || !manifest?.ui
      ? undefined
      : {id: manifest.id, name: manifest.name, ui: manifest.ui};
  }

  /** Scans again after launch, preserving unchanged running or failed instances. */
  refresh(): Promise<void> {
    return this.enqueue(async () => {
      if (this.phase === 'open') await this.scan();
    });
  }

  /** Persists the operator's choice before starting or stopping the instance. */
  setEnabled(key: number, enabled: boolean): Promise<boolean> {
    return this.enqueue(async () => {
      const entry = this.entries.get(key);
      if (!entry?.data || entry.folder.reason || this.phase !== 'open') {
        return false;
      }
      if (entry.enabled === enabled) return true;
      await entry.data.setEnabled(enabled);
      entry.enabled = enabled;
      delete entry.settingsProblem;
      if (enabled) this.start(entry);
      const stopping = enabled ? undefined : this.removeInstance(entry);
      this.changed();
      await stopping;
      return true;
    });
  }

  /** Replaces a failed instance only at the operator's request. */
  restart(key: number): Promise<boolean> {
    return this.enqueue(async () => {
      const entry = this.entries.get(key);
      if (
        !entry?.enabled ||
        entry.instance?.status.status !== 'problem' ||
        this.phase !== 'open'
      ) {
        return false;
      }
      await this.stop(entry.instance, entry.folder.manifest?.id);
      this.start(entry);
      this.changed();
      return true;
    });
  }

  /** Stops active and removed instances and prevents pending work from starting any more. */
  async stopAll(): Promise<void> {
    this.phase = 'closed';
    const stopping = Array.from(this.stopping);
    for (const entry of this.entries.values()) {
      stopping.push(this.removeInstance(entry));
    }
    await Promise.all(stopping);
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async scan(): Promise<void> {
    const folders = await this.options.scan();
    const previous = new Map(
      Array.from(this.entries.values(), entry => [entry.folder.name, entry]),
    );
    const next = new Map<number, Entry>();
    const starting: Entry[] = [];
    for (const folder of folders) {
      const old = previous.get(folder.name);
      if (old && samePlugin(old.folder, folder)) {
        old.folder = folder;
        next.set(old.key, old);
        previous.delete(folder.name);
      } else {
        const entry = await this.readEntry(folder);
        if (entry.enabled) starting.push(entry);
        next.set(entry.key, entry);
      }
    }
    if (this.phase !== 'open') return;
    const stopped = Promise.all(
      Array.from(previous.values(), entry => this.removeInstance(entry)),
    );
    await stopped;
    this.replaceEntries(next, starting);
  }

  private replaceEntries(entries: Map<number, Entry>, starting: Entry[]): void {
    if (this.phase !== 'open') return;
    this.entries = entries;
    for (const entry of starting) this.start(entry);
    this.changed();
  }

  private async readEntry(folder: PluginFolder): Promise<Entry> {
    const key = ++this.nextKey;
    if (!folder.manifest || folder.reason) return {key, folder, enabled: false};
    const data = this.options.data(folder.manifest.id);
    try {
      return {key, folder, data, enabled: await data.enabled()};
    } catch {
      this.options.log.warn('Could not read the plugin setting', {
        id: folder.manifest.id,
      });
      return {
        key,
        folder,
        data,
        enabled: false,
        settingsProblem: '플러그인 설정을 읽을 수 없습니다.',
      };
    }
  }

  private start(entry: Entry): void {
    const {
      data,
      folder: {main, manifest},
    } = entry;
    if (this.phase !== 'open' || !data || !main || !manifest) return;
    this.options.starting(entry.key);
    const instance = new PluginInstance({
      id: manifest.id,
      version: manifest.version,
      main,
      data,
      launch: this.options.launch,
      appVersion: this.options.appVersion,
      log: this.options.log,
      statusChanged: () => this.changed(),
      deliver: message => this.options.deliver(entry.key, message),
    });
    entry.instance = instance;
    instance
      .activate()
      .catch(() =>
        this.options.log.warn('Could not activate plugin', {id: manifest.id}),
      );
  }

  private removeInstance(entry: Entry): Promise<void> {
    const {instance} = entry;
    if (!instance) return Promise.resolve();
    this.options.removing(entry.key);
    delete entry.instance;
    return this.stop(instance, entry.folder.manifest?.id);
  }

  private stop(
    instance: PluginInstance,
    id: string | undefined,
  ): Promise<void> {
    const stopping = instance[Symbol.asyncDispose]()
      .catch(() => {
        this.options.log.warn('Could not stop plugin', {id});
      })
      .finally(() => {
        this.stopping.delete(stopping);
      });
    this.stopping.add(stopping);
    return stopping;
  }

  private changed(): void {
    if (this.phase === 'open') this.options.changed();
  }
}

function samePlugin(previous: PluginFolder, current: PluginFolder): boolean {
  return (
    previous.manifest?.id === current.manifest?.id &&
    previous.manifest?.version === current.manifest?.version &&
    previous.manifest?.ui?.page === current.manifest?.ui?.page &&
    previous.manifest?.ui?.width === current.manifest?.ui?.width &&
    previous.manifest?.ui?.height === current.manifest?.ui?.height &&
    previous.main === current.main &&
    previous.reason === current.reason
  );
}

function describe({
  key,
  folder,
  enabled,
  instance,
  settingsProblem,
}: Entry): PluginEntry {
  const {manifest} = folder;
  const state = instance?.status;
  const reason =
    folder.reason ??
    settingsProblem ??
    (state?.status === 'problem' ? state.reason : undefined);
  return {
    key,
    name: manifest?.name ?? folder.name.slice(0, 40),
    folderName: folder.name,
    ...(manifest ? {id: manifest.id, version: manifest.version} : {}),
    ...(manifest?.description === undefined
      ? {}
      : {description: manifest.description}),
    ...(manifest?.ui === undefined ? {} : {ui: manifest.ui}),
    ...(reason === undefined ? {} : {reason}),
    available: manifest !== undefined && folder.reason === undefined,
    enabled,
    status: reason === undefined ? (state?.status ?? 'off') : 'problem',
  };
}
