import type {CommandReply} from '@core/schema/plugins/messages';
import type {
  PluginCommand,
  PluginState,
  PluginUiDelivery,
} from '@core/schema/plugins/state';
import {PluginControlWindow} from './controlWindow';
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
  readonly deliver: (value: PluginUiDelivery) => void;
  readonly openFolder: () => Promise<void>;
}

/** Routes plugin IPC, coordinates startup, and publishes inventory and panel state. */
export class PluginSupervisor {
  private readonly inventory: PluginInventory;
  private readonly panel: PluginControlWindow;
  private closing: Promise<void> | undefined;

  constructor(private readonly options: Options) {
    this.panel = new PluginControlWindow(
      key => this.inventory.instance(key),
      () => this.changed(false),
    );
    this.inventory = new PluginInventory({
      ...options,
      launch: options.start,
      changed: () => this.changed(true),
      removing: key => this.panel.remove(key),
      starting: key => this.panel.starting(key),
      deliver: (key, message) => {
        const output = this.panel.output(key, message);
        if (output) options.deliver(output);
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

  openPage() {
    const panel = this.panel.state();
    return panel ? this.inventory.pageFor(panel.key) : undefined;
  }

  closeWindow(): boolean {
    const panel = this.panel.state();
    if (!panel) return false;
    this.panel.close(panel.key);
    return true;
  }

  /** Includes panel state only for the control window. */
  state(showPanel: boolean): PluginState {
    return {
      entries: this.inventory.list(),
      panel: showPanel ? this.panel.state() : null,
    };
  }

  /** Routes validated renderer requests and reports failures without logging inputs. */
  async command(command: PluginCommand): Promise<CommandReply> {
    if (this.closing) return UNAVAILABLE;
    try {
      switch (command.kind) {
        case 'ui':
          return this.panel.input(command) ? {} : UNAVAILABLE;
        case 'frame-ready':
          return this.panel.frameReady(command.session) ? {} : UNAVAILABLE;
        case 'open':
          return this.inventory.pageFor(command.key) &&
            this.panel.open(command.key)
            ? {}
            : UNAVAILABLE;
        case 'close':
          this.panel.close(command.key);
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

  /** Begins closing each panel and utility process once. */
  [Symbol.asyncDispose](): Promise<void> {
    this.closing ??= this.inventory.stopAll();
    return this.closing;
  }

  private changed(inventory: boolean): void {
    if (!this.closing) this.options.changed(this.state(true), inventory);
  }
}
