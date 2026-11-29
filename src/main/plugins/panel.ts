import {acceptsAction} from '@core/plugins';
import type {ActionReply} from '@core/schema/plugins/messages';
import type {PluginAction} from '@core/schema/plugins/panel';
import type {PluginState} from '@core/schema/plugins/state';
import type {PluginInstance} from './instance';

/** Owns the one open control panel and checks its incoming actions. */
export class PluginPanel {
  private key: number | undefined;

  constructor(
    private readonly instance: (key: number) => PluginInstance | undefined,
    private readonly changed: () => void,
  ) {}

  /** Returns the open panel's current rows, including an empty panel after failure. */
  state(): PluginState['panel'] {
    return this.key === undefined
      ? null
      : {key: this.key, rows: this.instance(this.key)?.panelRows() ?? []};
  }

  /** Opens a running plugin and closes the previous panel. */
  open(key: number): boolean {
    const instance = this.instance(key);
    if (instance?.status.status !== 'on') return false;
    if (this.key === key) return true;
    this.clear();
    this.key = key;
    instance.panel('open');
    this.changed();
    return true;
  }

  /** Closes only the panel the operator requested. */
  close(key: number): void {
    if (this.key !== key) return;
    this.clear();
    this.changed();
  }

  /** Closes the panel when its plugin is turned off or removed. */
  remove(key: number): void {
    if (this.key === key) this.clear();
  }

  /** Reopens the panel in a replacement process after it activates. */
  ready(key: number): void {
    if (this.key === key) this.instance(key)?.panel('open');
  }

  /** Publishes row changes when their panel is open. */
  rowsChanged(key: number): void {
    if (this.key === key) this.changed();
  }

  /** Validates and sends input, keeping the value only after successful delivery. */
  async action(key: number, action: PluginAction): Promise<ActionReply> {
    const instance = this.key === key ? this.instance(key) : undefined;
    if (instance?.status.status !== 'on') {
      return {error: '플러그인을 사용할 수 없습니다.'};
    }
    const row = instance.row(action.id);
    if (!row || !acceptsAction(row, action)) {
      return {error: '플러그인 입력값을 사용할 수 없습니다.'};
    }
    const reply = await instance.action(action);
    return reply.error !== undefined || action.value === undefined
      ? reply
      : instance.commit(row, action.value);
  }

  private clear(): void {
    const key = this.key;
    this.key = undefined;
    if (key !== undefined) this.instance(key)?.panel('close');
  }
}
