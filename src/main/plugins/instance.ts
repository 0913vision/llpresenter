import {UiRateLimit} from '@core/plugins';
import type {PluginEvent, SecretRequest} from '@core/schema/plugins/messages';
import {
  PLUGIN_UI_API,
  type PluginUiMessage,
} from '@core/schema/plugins/uiMessage';
import type {Logger} from '../base/log';
import {PluginRun, type PluginProcess} from './process';
import type {PluginData} from './storage';

type InstanceState =
  | {readonly status: 'starting' | 'on' | 'off'}
  | {readonly status: 'problem'; readonly reason: string};

export interface PluginInstanceOptions {
  readonly id: string;
  readonly version: string;
  readonly main: string;
  readonly appVersion: string;
  readonly data: PluginData;
  readonly launch: (id: string) => PluginProcess;
  readonly log: Pick<Logger, 'info' | 'warn' | 'error'>;
  readonly statusChanged: () => void;
  readonly deliver: (message: PluginUiMessage) => void;
}

/** Owns one attempt to start a plugin and the messages from its process. */
export class PluginInstance {
  private state: InstanceState = {status: 'starting'};
  private run: PluginRun | undefined;
  private readonly inbound = new UiRateLimit();
  private readonly outbound = new UiRateLimit();

  constructor(private readonly options: PluginInstanceOptions) {}

  async activate(): Promise<void> {
    const {id, version, data, log} = this.options;
    try {
      await data.prepare();
      if (this.state.status !== 'starting') return;
      const run = new PluginRun(this.options.launch(id), {
        ready: () => this.setState({status: 'on'}),
        failed: reason => this.failed(reason),
        invalid: reason => this.invalid(reason),
        receive: message => this.receive(message),
        secret: request => this.secret(request),
        stopped: () => {
          this.run = undefined;
          log.info('Plugin stopped', {id, version});
        },
      });
      this.run = run;
      log.info('Plugin started', {id, version});
      run.start({
        kind: 'start',
        api: PLUGIN_UI_API,
        main: this.options.main,
        appVersion: this.options.appVersion,
        dataFolder: data.folder,
      });
    } catch {
      if (this.state.status === 'starting') {
        this.failed('플러그인을 시작할 수 없습니다.');
      }
    }
  }

  get status(): InstanceState {
    return this.state;
  }

  panel(event: 'open' | 'close'): void {
    this.run?.panel(event);
  }

  ui(message: PluginUiMessage): void {
    if (this.allow(this.inbound)) this.run?.ui(message);
  }

  [Symbol.asyncDispose](): Promise<void> {
    this.state = {status: 'off'};
    return this.run?.[Symbol.asyncDispose]() ?? Promise.resolve();
  }

  private receive(message: Exclude<PluginEvent, {kind: 'secret'}>): void {
    switch (message.kind) {
      case 'ui':
        if (this.allow(this.outbound)) this.options.deliver(message.message);
        break;
      case 'log':
        this.options.log[message.level]('Plugin log', {
          id: this.options.id,
          text: message.text.replace(/[\r\n\u2028\u2029]/g, ' '),
        });
        break;
    }
  }

  private async secret(request: SecretRequest): Promise<string | undefined> {
    const {secrets} = this.options.data;
    switch (request.operation) {
      case 'get':
        return secrets.get(request.name);
      case 'set':
        await secrets.set(request.name, request.value);
        return undefined;
      case 'delete':
        await secrets.delete(request.name);
        return undefined;
    }
  }

  private allow(rate: UiRateLimit): boolean {
    const now = performance.now();
    if (rate.accept(now)) return true;
    if (rate.shouldWarn(now)) this.warn('UI message rate exceeded');
    return false;
  }

  private setState(state: InstanceState): void {
    this.state = state;
    this.options.statusChanged();
  }

  private failed(reason: string): void {
    this.options.log.warn('Plugin failed', {id: this.options.id, reason});
    this.setState({status: 'problem', reason});
  }

  private invalid(reason: string): void {
    if (this.outbound.shouldWarn(performance.now())) this.warn(reason);
  }

  private warn(reason: string): void {
    this.options.log.warn('Dropped plugin message', {
      id: this.options.id,
      reason,
    });
  }
}
