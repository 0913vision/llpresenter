import {applyPanelPatch, restoreKept} from '@core/plugins';
import {PLUGIN_API} from '@core/schema/plugins/manifest';
import type {ActionReply, PluginEvent} from '@core/schema/plugins/messages';
import {
  MAX_PANEL_TEXT,
  type KeptValues,
  type PluginAction,
  type PluginRow,
  type PluginValue,
} from '@core/schema/plugins/panel';
import type {Logger} from '../base/log';
import {PluginRun, type PluginProcess} from './process';
import type {PluginData, PluginValues} from './storage';

const NOT_RUNNING = '플러그인이 실행 중이 아닙니다.';
const STORAGE_ERROR = '플러그인 설정을 저장하지 못했습니다.';

type InstanceState =
  | {readonly status: 'starting' | 'on' | 'off'}
  | {readonly status: 'problem'; readonly reason: string};

/** The installation and app services bound to one run of a plugin. */
export interface PluginInstanceOptions {
  readonly id: string;
  readonly version: string;
  readonly main: string;
  readonly appVersion: string;
  readonly data: PluginData;
  readonly launch: (id: string) => PluginProcess;
  readonly log: Pick<Logger, 'info' | 'warn' | 'error'>;
  readonly statusChanged: () => void;
  readonly rowsChanged: () => void;
}

/** Owns one attempt to start a plugin, its current rows and its kept values. */
export class PluginInstance {
  private state: InstanceState = {status: 'starting'};
  private run: PluginRun | undefined;
  private rows: PluginRow[] = [];
  private initialValues: KeptValues | undefined;
  private values: PluginValues | undefined;
  private saves = Promise.resolve();
  private stopping: Promise<void> | undefined;

  constructor(private readonly options: PluginInstanceOptions) {}

  /** Reads the kept values and starts the child if the attempt is still live. */
  async activate(): Promise<void> {
    const {id, version, data, log} = this.options;
    try {
      const values = await data.read();
      if (this.state.status !== 'starting') return;
      this.values = values;
      this.initialValues = values.plain;
      const run = new PluginRun(this.options.launch(id), {
        ready: () => this.setState({status: 'on'}),
        failed: reason => this.failed(reason),
        invalid: reason => this.invalid(reason),
        receive: message => this.receive(message),
        stopped: () => {
          this.run = undefined;
          log.info('Plugin stopped', {id, version});
        },
      });
      this.run = run;
      log.info('Plugin started', {id, version});
      run.start({
        kind: 'start',
        api: PLUGIN_API,
        main: this.options.main,
        appVersion: this.options.appVersion,
        dataFolder: data.folder,
        kept: {...values.plain, ...values.secret},
      });
    } catch {
      if (this.state.status === 'starting') {
        this.failed('플러그인을 시작할 수 없습니다.');
      }
    }
  }

  /** Gives the inventory the status and any process failure reason. */
  get status(): InstanceState {
    return this.state;
  }

  /** Captures the rows for a renderer state update. */
  panelRows(): PluginRow[] {
    return [...this.rows];
  }

  /** Finds the current row for an incoming control action. */
  row(id: string): PluginRow | undefined {
    return this.rows.find(row => row.id === id);
  }

  /** Notifies the plugin of its panel opening or closing. */
  panel(event: 'open' | 'close'): void {
    this.run?.panel(event);
  }

  /** Sends an action after the panel has checked it against the current row. */
  action(action: PluginAction): Promise<ActionReply> {
    return this.run?.action(action) ?? Promise.resolve({error: NOT_RUNNING});
  }

  /** Serializes field writes and reflects accepted input in the same row. */
  commit(row: PluginRow, value: PluginValue): Promise<ActionReply> {
    const next = this.saves.then(() => this.saveValue(row, value));
    this.saves = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  /** Cancels a pending start or deactivates the child and finishes accepted saves. */
  [Symbol.asyncDispose](): Promise<void> {
    if (this.stopping) return this.stopping;
    this.state = {status: 'off'};
    this.rows = [];
    const process = this.run?.[Symbol.asyncDispose]() ?? Promise.resolve();
    this.stopping = Promise.all([process, this.saves]).then(() => undefined);
    return this.stopping;
  }

  private async saveValue(
    row: PluginRow,
    value: PluginValue,
  ): Promise<ActionReply> {
    if (this.state.status !== 'on') return {error: NOT_RUNNING};
    if ('keep' in row && row.keep && this.values) {
      try {
        this.values = await this.options.data.save(this.values, {
          id: row.id,
          value,
          secret: row.kind === 'secret',
        });
      } catch {
        this.options.log.warn('Could not save plugin values', {
          id: this.options.id,
        });
        return {error: STORAGE_ERROR};
      }
    }
    const index = this.rows.indexOf(row);
    if (index !== -1 && row.kind !== 'secret') {
      const updated = applyPanelPatch(row, {value});
      if (updated) {
        this.rows[index] = updated;
        this.options.rowsChanged();
      }
    }
    return {};
  }

  private receive(message: PluginEvent): void {
    switch (message.kind) {
      case 'set':
        this.rows = this.initialValues
          ? restoreKept(message.rows, this.initialValues)
          : message.rows;
        this.initialValues = undefined;
        this.options.rowsChanged();
        break;
      case 'update': {
        const row = this.row(message.id);
        const updated = row && applyPanelPatch(row, message.patch);
        if (!row || !updated) {
          this.invalid('invalid panel update');
          return;
        }
        this.rows[this.rows.indexOf(row)] = updated;
        this.options.rowsChanged();
        break;
      }
      case 'log':
        this.options.log[message.level]('Plugin log', {
          id: this.options.id,
          text: message.text
            .slice(0, MAX_PANEL_TEXT)
            .replace(/[\r\n\u2028\u2029]/g, ' '),
        });
        break;
    }
  }

  private setState(state: InstanceState): void {
    this.state = state;
    this.options.statusChanged();
  }

  private failed(reason: string): void {
    this.rows = [];
    this.options.log.warn('Plugin failed', {id: this.options.id, reason});
    this.setState({status: 'problem', reason});
  }

  private invalid(reason: string): void {
    this.options.log.warn('Dropped plugin message', {
      id: this.options.id,
      reason,
    });
  }
}
