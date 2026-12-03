import {
  parsePluginMessage,
  type HostMessage,
  type PluginEvent,
  type SecretRequest,
} from '@core/schema/plugins/messages';
import type {PluginUiMessage} from '@core/schema/plugins/uiMessage';

export const ACTIVATE_TIMEOUT_MS = 10_000;
export const DEACTIVATE_TIMEOUT_MS = 2_000;
const MAX_SECRET_REQUESTS = 32;
type StartMessage = Extract<HostMessage, {kind: 'start'}>;

export interface PluginProcess {
  postMessage(message: HostMessage): void;
  watch(hooks: {message: (value: unknown) => void; exit: () => void}): void;
  kill(): void;
}

interface RunHooks {
  ready(): void;
  failed(reason: string): void;
  invalid(reason: string): void;
  receive(message: Exclude<PluginEvent, {kind: 'secret'}>): void;
  secret(request: SecretRequest): Promise<string | undefined>;
  stopped(): void;
}

/** Owns one utility process and its activation and shutdown deadlines. */
export class PluginRun {
  private phase: 'starting' | 'running' | 'stopping' | 'stopped' = 'starting';
  private readonly activated: ReturnType<typeof setTimeout>;
  private readonly secrets = new Set<number>();
  private stopping: ReturnType<typeof setTimeout> | undefined;
  private readonly ended = Promise.withResolvers<undefined>();

  constructor(
    private readonly child: PluginProcess,
    private readonly hooks: RunHooks,
  ) {
    this.activated = setTimeout(
      () =>
        this.fail(
          '플러그인을 시작하지 못했습니다. 시작 시간이 초과되었습니다.',
        ),
      ACTIVATE_TIMEOUT_MS,
    );
  }

  start(message: StartMessage): void {
    this.child.watch({
      message: value => this.receive(value),
      exit: () => {
        if (this.phase === 'stopping') this.finish(false);
        else {
          this.fail(
            '플러그인 실행을 계속하지 못했습니다. 플러그인 프로세스가 종료되었습니다.',
            false,
          );
        }
      },
    });
    this.send(message);
  }

  panel(event: 'open' | 'close'): void {
    if (this.phase === 'running') this.send({kind: event});
  }

  ui(message: PluginUiMessage): void {
    if (this.phase === 'running') this.send({kind: 'ui', message});
  }

  [Symbol.asyncDispose](): Promise<void> {
    if (this.phase === 'starting' || this.phase === 'running') {
      this.phase = 'stopping';
      clearTimeout(this.activated);
      this.stopping = setTimeout(
        () => this.finish(true),
        DEACTIVATE_TIMEOUT_MS,
      );
      this.send({kind: 'stop'});
    }
    return this.ended.promise;
  }

  private receive(value: unknown): void {
    if (this.phase === 'stopped') return;
    const parsed = parsePluginMessage(value);
    if (!parsed.ok) {
      this.hooks.invalid('invalid message shape');
      return;
    }
    const message = parsed.value;
    if (message.kind === 'secret') {
      this.handleSecret(message.ticket, message.request).catch(() =>
        this.hooks.invalid('secret request failed'),
      );
      return;
    }
    if (this.phase === 'stopping') {
      if (message.kind === 'stopped') this.finish(true);
      return;
    }
    switch (message.kind) {
      case 'ready':
        if (this.phase !== 'starting') {
          this.hooks.invalid('unexpected activation reply');
          return;
        }
        this.phase = 'running';
        clearTimeout(this.activated);
        this.hooks.ready();
        break;
      case 'failed':
        this.fail('플러그인을 시작할 수 없습니다.');
        break;
      case 'stopped':
      case 'invalid':
        this.hooks.invalid('invalid plugin API call');
        break;
      case 'log':
      case 'ui':
        this.hooks.receive(message);
    }
  }

  private async handleSecret(
    ticket: number,
    request: SecretRequest,
  ): Promise<void> {
    if (this.secrets.has(ticket)) return;
    if (this.secrets.size >= MAX_SECRET_REQUESTS) {
      this.send({kind: 'secret', ticket, ok: false});
      return;
    }
    this.secrets.add(ticket);
    try {
      const value = await this.hooks.secret(request);
      this.send({
        kind: 'secret',
        ticket,
        ok: true,
        ...(value === undefined ? {} : {value}),
      });
    } catch {
      this.send({kind: 'secret', ticket, ok: false});
    } finally {
      this.secrets.delete(ticket);
    }
  }

  private send(message: HostMessage): void {
    if (this.phase === 'stopped') return;
    try {
      this.child.postMessage(message);
    } catch {
      if (this.phase === 'stopping') this.finish(true);
      else this.fail('플러그인에 연결할 수 없습니다.');
    }
  }

  private fail(reason: string, kill = true): void {
    if (this.phase === 'stopped') return;
    this.hooks.failed(reason);
    this.finish(kill);
  }

  private finish(kill: boolean): void {
    this.phase = 'stopped';
    clearTimeout(this.activated);
    clearTimeout(this.stopping);
    try {
      if (kill) this.child.kill();
    } finally {
      this.hooks.stopped();
      this.ended.resolve(undefined);
    }
  }
}
