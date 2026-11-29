import {pathToFileURL} from 'node:url';
import {
  parseHostMessage,
  parsePluginMessage,
  type HostMessage,
  type PluginMessage,
} from '@core/schema/plugins/messages';
import {MAX_PANEL_TEXT, type PluginAction} from '@core/schema/plugins/panel';

/** The message channel between the loader and the app's plugin supervisor. */
export interface HostPort {
  postMessage(message: PluginMessage): void;
  listen(listener: (message: unknown) => void): void;
}

type Start = Extract<HostMessage, {kind: 'start'}>;
type ActionHandler = (action: PluginAction) => unknown;
type PanelHandler = () => unknown;

class Handlers {
  action: ActionHandler | undefined;
  open: PanelHandler | undefined;
  close: PanelHandler | undefined;

  on(
    ...registration:
      | [event: 'action', handler: ActionHandler]
      | [event: 'open' | 'close', handler: PanelHandler]
  ): void {
    const [event, handler] = registration;
    if (event === 'action') this.action = handler;
    else this[event] = handler;
  }
}

/** Attaches the plugin API to a utility process port. */
export function runPluginHost(port: HostPort): void {
  const handlers = new Handlers();
  let started = false;
  let stopping = false;
  let deactivate: (() => unknown) | undefined;

  function send(message: unknown): void {
    if (stopping) return;
    const parsed = parsePluginMessage(message);
    port.postMessage(parsed.ok ? parsed.value : {kind: 'invalid'});
  }

  function log(level: 'info' | 'warn' | 'error', text: unknown): void {
    send({
      kind: 'log',
      level,
      text:
        typeof text === 'string' && text.length <= MAX_PANEL_TEXT
          ? text.replace(/[\r\n]/g, ' ')
          : text,
    });
  }

  async function start(message: Start): Promise<void> {
    const {api, appVersion, main, dataFolder, kept} = message;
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
        kept,
        panel: {
          set: (rows: unknown) => send({kind: 'set', rows}),
          update: (id: unknown, patch: unknown) =>
            send({kind: 'update', id, patch}),
        },
        on: handlers.on.bind(handlers),
        log: {
          info: (text: unknown) => log('info', text),
          warn: (text: unknown) => log('warn', text),
          error: (text: unknown) => log('error', text),
        },
      });
      send({kind: 'ready'});
    } catch {
      send({kind: 'failed'});
    }
  }

  async function action(ticket: number, input: PluginAction): Promise<void> {
    try {
      const value = await handlers.action?.(input);
      const error = actionError(value);
      send({
        kind: 'answer',
        ticket,
        result: error === undefined ? {} : {error},
      });
    } catch (error) {
      send({
        kind: 'answer',
        ticket,
        result: {error: actionError(error) ?? '플러그인 작업에 실패했습니다.'},
      });
    }
  }

  async function lifecycle(event: 'open' | 'close' | 'stop'): Promise<void> {
    try {
      if (event === 'stop') await deactivate?.();
      else await handlers[event]?.();
    } catch {
      if (event !== 'stop') {
        send({kind: 'log', level: 'warn', text: 'Plugin panel handler failed'});
      }
    } finally {
      if (event === 'stop') port.postMessage({kind: 'stopped'});
    }
  }

  port.listen(raw => {
    const parsed = parseHostMessage(raw);
    if (!parsed.ok || stopping) return;
    const message = parsed.value;
    switch (message.kind) {
      case 'start':
        if (!started) {
          started = true;
          start(message).catch(onPortError);
        }
        break;
      case 'action':
        action(message.ticket, message.action).catch(onPortError);
        break;
      case 'open':
      case 'close':
        lifecycle(message.kind).catch(onPortError);
        break;
      case 'stop':
        stopping = true;
        lifecycle('stop').catch(onPortError);
        break;
    }
  });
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

function actionError(value: unknown): string | undefined {
  const message =
    value instanceof Error
      ? value.message
      : typeof value === 'object' && value !== null && 'error' in value
        ? value.error
        : value;
  if (typeof message !== 'string') return undefined;
  return message.length <= MAX_PANEL_TEXT
    ? message
    : '플러그인 작업에 실패했습니다.';
}

function onPortError(): void {
  process.exitCode = 1;
}
