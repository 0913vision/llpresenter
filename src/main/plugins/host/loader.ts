import {pathToFileURL} from 'node:url';
import {UiRateLimit} from '@core/plugins';
import {
  parseHostMessage,
  parsePluginMessage,
  type HostMessage,
  type PluginMessage,
} from '@core/schema/plugins/messages';
import {PLUGIN_UI_API} from '@core/schema/plugins/uiMessage';

export interface HostPort {
  postMessage(message: PluginMessage): void;
  listen(listener: (message: unknown) => void): void;
}

type Start = Extract<HostMessage, {kind: 'start'}>;
type SecretReply = Extract<HostMessage, {kind: 'secret'}>;
type Registration =
  | [event: 'ui', handler: (data: unknown) => unknown]
  | [event: 'open' | 'close', handler: () => unknown];
const MAX_SECRET_REQUESTS = 32;

/** Attaches API 2 to a utility process port. */
export function runPluginHost(port: HostPort): void {
  const lifecycleHandlers: Partial<Record<'open' | 'close', () => unknown>> =
    {};
  let uiHandler: ((data: unknown) => unknown) | undefined;
  let started = false;
  let opened = false;
  let stopping = false;
  let deactivate: (() => unknown) | undefined;
  const rate = new UiRateLimit();
  const secrets = createSecretClient(port);

  function send(message: unknown): void {
    if (stopping) return;
    const parsed = parsePluginMessage(message);
    port.postMessage(parsed.ok ? parsed.value : {kind: 'invalid'});
  }

  function post(data: unknown): void {
    if (!opened || stopping) return;
    const now = performance.now();
    if (rate.accept(now)) {
      send({kind: 'ui', message: {llp: PLUGIN_UI_API, data}});
    } else if (rate.shouldWarn(now)) {
      send({
        kind: 'log',
        level: 'warn',
        text: 'Dropped plugin UI message above the rate limit',
      });
    }
  }

  async function start(message: Start): Promise<void> {
    const {api, appVersion, main, dataFolder} = message;
    try {
      const imported: unknown = await import(pathToFileURL(main).href);
      if (stopping) return;
      const plugin = moduleExports(imported);
      if (plugin === undefined) {
        send({kind: 'failed'});
        return;
      }
      deactivate = plugin.deactivate;
      await plugin.activate({
        api,
        appVersion,
        dataFolder,
        ui: {post},
        secrets: secrets.api,
        on(...[event, handler]: Registration) {
          if (event === 'ui') uiHandler = handler;
          else lifecycleHandlers[event] = handler;
        },
        log: {
          info: (text: unknown) => send({kind: 'log', level: 'info', text}),
          warn: (text: unknown) => send({kind: 'log', level: 'warn', text}),
          error: (text: unknown) => send({kind: 'log', level: 'error', text}),
        },
      });
      send({kind: 'ready'});
    } catch {
      send({kind: 'failed'});
    }
  }

  async function handle(
    event: 'open' | 'close' | 'ui',
    data?: unknown,
  ): Promise<void> {
    try {
      if (event === 'ui') {
        if (opened) await uiHandler?.(data);
      } else {
        opened = event === 'open';
        await lifecycleHandlers[event]?.();
      }
    } catch {
      send({kind: 'log', level: 'warn', text: 'Plugin UI handler failed'});
    }
  }

  async function stop(): Promise<void> {
    try {
      await deactivate?.();
    } finally {
      secrets.close();
      port.postMessage({kind: 'stopped'});
    }
  }

  port.listen(raw => {
    const parsed = parseHostMessage(raw);
    if (!parsed.ok) return;
    const message = parsed.value;
    if (message.kind === 'secret') {
      secrets.receive(message);
      return;
    }
    if (stopping) return;
    switch (message.kind) {
      case 'start':
        if (!started) {
          started = true;
          start(message).catch(onPortError);
        }
        break;
      case 'ui':
        handle('ui', message.message.data).catch(onPortError);
        break;
      case 'open':
      case 'close':
        handle(message.kind).catch(onPortError);
        break;
      case 'stop':
        stopping = true;
        stop().catch(onPortError);
        break;
    }
  });
}

function createSecretClient(port: HostPort) {
  const pending = new Map<number, PromiseWithResolvers<string | undefined>>();
  let ticket = 0;
  let closed = false;

  async function send(request: unknown): Promise<string | undefined> {
    if (closed || pending.size >= MAX_SECRET_REQUESTS) {
      throw new Error('Plugin secret store unavailable');
    }
    const id = ++ticket;
    const parsed = parsePluginMessage({kind: 'secret', ticket: id, request});
    if (!parsed.ok) throw new Error('Invalid plugin secret request');
    const answer = Promise.withResolvers<string | undefined>();
    pending.set(id, answer);
    try {
      port.postMessage(parsed.value);
      return await answer.promise;
    } finally {
      pending.delete(id);
    }
  }

  return {
    api: {
      get: (name: unknown) => send({operation: 'get', name}),
      async set(name: unknown, value: unknown) {
        await send({operation: 'set', name, value});
      },
      async delete(name: unknown) {
        await send({operation: 'delete', name});
      },
    },
    receive({ticket: id, ok, value}: SecretReply) {
      const answer = pending.get(id);
      if (ok) answer?.resolve(value);
      else answer?.reject(new Error('Plugin secret store unavailable'));
    },
    close() {
      closed = true;
      for (const answer of pending.values()) {
        answer.reject(new Error('Plugin secret store unavailable'));
      }
      pending.clear();
    },
  };
}

interface PluginModule {
  activate(host: unknown): unknown;
  deactivate?: () => unknown;
}

function isModule(value: unknown): value is PluginModule {
  return (
    typeof value === 'object' &&
    value !== null &&
    'activate' in value &&
    typeof value.activate === 'function' &&
    (!('deactivate' in value) || typeof value.deactivate === 'function')
  );
}

function moduleExports(value: unknown): PluginModule | undefined {
  if (isModule(value)) return value;
  if (
    typeof value === 'object' &&
    value !== null &&
    'default' in value &&
    isModule(value.default)
  ) {
    return value.default;
  }
  return undefined;
}

function onPortError(): void {
  process.exitCode = 1;
}
