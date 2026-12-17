import type {CommandReply} from '@core/schema/plugins/messages';
import type {
  PluginCommand,
  PluginState,
  PluginUiDelivery,
} from '@core/schema/plugins/state';
import {PluginControlWindows, type OpenPluginWindow} from './controlWindow';
import {PluginInventory, type PluginInventoryOptions} from './inventory';

const UNAVAILABLE = {error: '플러그인을 사용할 수 없습니다.'};

/** The app services exposed to the plugin feature. */
interface Options extends Pick<
  PluginInventoryOptions,
  'scan' | 'data' | 'appVersion' | 'log'
> {
  readonly ready: Promise<boolean>;
  readonly start: PluginInventoryOptions['launch'];
  readonly changed: (state: PluginState, inventory: boolean) => void;
  readonly deliver: (key: number, value: PluginUiDelivery) => void;
  readonly openWindow: OpenPluginWindow;
  readonly openFolder: () => Promise<void>;
}

/** Routes plugin IPC, coordinates startup, and publishes inventory and window state. */
export class PluginSupervisor {
  private readonly inventory: PluginInventory;
  private readonly windows: PluginControlWindows;
  private closing: Promise<void> | undefined;

  constructor(private readonly options: Options) {
    this.windows = new PluginControlWindows(
      key => this.inventory.instance(key),
      options.openWindow,
      () => this.changed(false),
    );
    this.inventory = new PluginInventory({
      ...options,
      launch: options.start,
      changed: () => this.changed(true),
      removing: key => this.windows.close(key),
      starting: key => this.windows.starting(key),
      deliver: (key, message) => {
        const output = this.windows.output(key, message);
        if (output) options.deliver(key, output);
      },
    });
    options.ready
      .then(async ready => {
        if (ready) await this.inventory.initialize();
      })
      .catch((error: unknown) =>
        options.log.warn('Could not scan the plugin folder', error),
      );
  }

  folderFor(id: string): string | undefined {
    return this.inventory.folderFor(id);
  }

  /** Gives the control window the full list and keeps its last selected panel. */
  state(showPanel: boolean): PluginState {
    const panels = showPanel ? this.windows.list() : [];
    return {
      entries: this.inventory.list(),
      panel: panels.at(-1) ?? null,
      ...(panels.length > 0 ? {panels} : {}),
    };
  }

  /** Gives the detached renderer only its own entry and page session. */
  windowState(key: number): PluginState {
    return {
      entries: this.inventory.list().filter(entry => entry.key === key),
      panel: this.windows.state(key),
    };
  }

  windowCommand(key: number, command: PluginCommand): Promise<CommandReply> {
    if (command.kind === 'close' && command.key === key) {
      return this.command(command);
    }
    if (
      (command.kind === 'ui' || command.kind === 'frame-ready') &&
      this.windows.state(key)?.session === command.session
    ) {
      return this.command(command);
    }
    return Promise.resolve(UNAVAILABLE);
  }

  /** Routes validated renderer requests and reports failures without logging inputs. */
  async command(command: PluginCommand): Promise<CommandReply> {
    if (this.closing) return UNAVAILABLE;
    try {
      switch (command.kind) {
        case 'ui':
          return this.windows.input(command) ? {} : UNAVAILABLE;
        case 'frame-ready':
          return this.windows.frameReady(command.session) ? {} : UNAVAILABLE;
        case 'open': {
          const page = this.inventory.pageFor(command.key);
          return page && this.windows.open(command.key, page)
            ? {}
            : UNAVAILABLE;
        }
        case 'close':
          this.windows.close(command.key);
          return {};
        case 'enable':
          return (await this.inventory.setEnabled(command.key, command.enabled))
            ? {}
            : UNAVAILABLE;
        case 'restart':
          return (await this.inventory.restart(command.key)) ? {} : UNAVAILABLE;
        case 'refresh':
          await this.inventory.refresh();
          return {};
        case 'folder':
          await this.options.openFolder();
          return {};
      }
    } catch {
      this.options.log.warn('Plugin operation failed', {kind: command.kind});
      return {error: '플러그인 작업을 완료하지 못했습니다.'};
    }
  }

  /** Begins closing each window and utility process once. */
  [Symbol.asyncDispose](): Promise<void> {
    this.closing ??= this.inventory.stopAll();
    return this.closing;
  }

  private changed(inventory: boolean): void {
    if (!this.closing) this.options.changed(this.state(true), inventory);
  }
}
