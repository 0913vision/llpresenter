import {
  parsePluginMessage,
  type ActionReply,
  type HostMessage,
  type PluginEvent,
} from '@core/schema/plugins/messages';
import {ACTION_TIMEOUT_MS, type PluginAction} from '@core/schema/plugins/panel';

/** The maximum time for the plugin to activate. */
export const ACTIVATE_TIMEOUT_MS = 10_000;
/** The grace period before killing a deactivating child. */
export const DEACTIVATE_TIMEOUT_MS = 2_000;
const MAX_PENDING_ACTIONS = 100;
const NOT_RUNNING = '플러그인이 실행 중이 아닙니다.';
const NO_ANSWER = '플러그인이 응답하지 않습니다.';

type StartMessage = Extract<HostMessage, {kind: 'start'}>;

/** The message and shutdown port for a utility child. */
export interface PluginProcess {
  postMessage(message: HostMessage): void;
  watch(hooks: {message: (value: unknown) => void; exit: () => void}): void;
  kill(): void;
}

interface PendingAction {
  readonly resolve: (reply: ActionReply) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

interface RunHooks {
  ready(): void;
  failed(reason: string): void;
  invalid(reason: string): void;
  receive(message: PluginEvent): void;
  stopped(): void;
}

/** Owns one utility process, its deadlines and outstanding requests. */
export class PluginRun {
  private phase: 'starting' | 'running' | 'stopping' | 'stopped' = 'starting';
  private readonly activated: ReturnType<typeof setTimeout>;
  private readonly pending = new Map<number, PendingAction>();
  private nextTicket = 0;
  private stopping: ReturnType<typeof setTimeout> | undefined;
  private readonly ended = Promise.withResolvers<undefined>();

  constructor(
    private readonly child: PluginProcess,
    private readonly hooks: RunHooks,
  ) {
    this.activated = setTimeout(
      () => this.fail('플러그인 시작 시간이 초과되었습니다.'),
      ACTIVATE_TIMEOUT_MS,
    );
  }

  /** Attaches the child listeners before sending the activation data. */
  start(message: StartMessage): void {
    this.child.watch({
      message: value => this.receive(value),
      exit: () => {
        if (this.phase === 'stopping') this.finish(false);
        else this.fail('플러그인 실행이 종료되었습니다.', false);
      },
    });
    this.send(message);
  }

  /** Reports a panel event while the child is active. */
  panel(event: 'open' | 'close'): void {
    if (this.phase === 'running') this.send({kind: event});
  }

  /** Sends a request and returns its bounded reply. */
  action(action: PluginAction): Promise<ActionReply> {
    if (this.phase !== 'running') return Promise.resolve({error: NOT_RUNNING});
    if (this.pending.size >= MAX_PENDING_ACTIONS) {
      return Promise.resolve({error: '플러그인이 작업을 처리 중입니다.'});
    }
    const ticket = ++this.nextTicket;
    const reply = Promise.withResolvers<ActionReply>();
    const timer = setTimeout(
      () => this.answer(ticket, {error: NO_ANSWER}),
      ACTION_TIMEOUT_MS,
    );
    this.pending.set(ticket, {resolve: reply.resolve, timer});
    this.send({kind: 'action', ticket, action});
    return reply.promise;
  }

  /** Requests deactivation and kills the child when it replies or times out. */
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
      case 'answer':
        this.answer(message.ticket, message.result);
        break;
      case 'stopped':
      case 'invalid':
        this.hooks.invalid('invalid plugin API call');
        break;
      case 'log':
      case 'set':
      case 'update':
        this.hooks.receive(message);
    }
  }

  private answer(ticket: number, reply: ActionReply): void {
    const action = this.pending.get(ticket);
    if (!action) return;
    this.pending.delete(ticket);
    clearTimeout(action.timer);
    action.resolve(reply);
  }

  private send(message: HostMessage): void {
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
    for (const ticket of this.pending.keys()) {
      this.answer(ticket, {error: NOT_RUNNING});
    }
    try {
      if (kill) this.child.kill();
    } finally {
      this.hooks.stopped();
      this.ended.resolve(undefined);
    }
  }
}
