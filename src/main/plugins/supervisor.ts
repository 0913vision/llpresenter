import type {ActionReply} from '@core/schema/plugins/messages';
import type {PluginCommand, PluginState} from '@core/schema/plugins/state';
import {PluginInventory, type PluginInventoryOptions} from './inventory';
import {PluginPanel} from './panel';

const UNAVAILABLE = {error: '플러그인을 사용할 수 없습니다.'};

/** The app services exposed to the plugin feature. */
interface Options extends Pick<
  PluginInventoryOptions,
  'scan' | 'data' | 'appVersion' | 'log'
> {
  readonly ready: Promise<boolean>;
  readonly start: PluginInventoryOptions['launch'];
  readonly changed: (state: PluginState, inventory: boolean) => void;
  readonly openFolder: () => Promise<void>;
}

/** Routes plugin IPC, coordinates startup, and publishes inventory and panel state. */
export class PluginSupervisor {
  private readonly inventory: PluginInventory;
  private readonly panel: PluginPanel;
  private closing: Promise<void> | undefined;

  constructor(private readonly options: Options) {
    this.panel = new PluginPanel(
      key => this.inventory.instance(key),
      () => this.changed(false),
    );
    this.inventory = new PluginInventory({
      ...options,
      launch: options.start,
      changed: () => this.changed(true),
      removing: key => this.panel.remove(key),
      rowsChanged: key => this.panel.rowsChanged(key),
      ready: key => this.panel.ready(key),
    });
    options.ready
      .then(async ready => {
        if (ready) await this.inventory.initialize();
      })
      .catch((error: unknown) =>
        options.log.warn('Could not scan the plugin folder', error),
      );
  }

  /** Includes panel state only for the control window. */
  state(showPanel: boolean): PluginState {
    return {
      entries: this.inventory.list(),
      panel: showPanel ? this.panel.state() : null,
    };
  }

  /** Routes validated renderer requests and reports failures without logging inputs. */
  async command(command: PluginCommand): Promise<ActionReply> {
    if (this.closing) return UNAVAILABLE;
    try {
      switch (command.kind) {
        case 'action':
          return await this.panel.action(command.key, command.action);
        case 'open':
          return this.panel.open(command.key) ? {} : UNAVAILABLE;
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
      return {error: '플러그인 작업에 실패했습니다.'};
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
