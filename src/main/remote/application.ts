import {buildRemoteStatus, remoteCommands} from '@core/remote';
import {messageBlankNames} from '@core/overlays';
import type {SettingsReader} from '@core/schema/app/settingsReader';
import {parseLiveCommand} from '@core/schema/live/liveCommand';
import type {RemoteRoute} from '@core/schema/remote/routes';
import type {MessageTemplate} from '@core/schema/tools/messages';
import type {RemoteControlRequest} from '@core/schema/remote/control';
import type {LiveStore} from '../live/store';
import type {RemoteBridge} from './bridge';
import type {RemoteAnswer, RemoteServerPort} from './server';
import type {Logger} from '../base/log';

interface RemoteOptions {
  readonly settings: SettingsReader;
  readonly store: Pick<
    LiveStore,
    'state' | 'subscribe' | 'timerNow' | 'dispatchCommitted'
  >;
  readonly bridge: Pick<RemoteBridge, 'ask'>;
  readonly app: {name: string; version: string};
  readonly audioTitle: () => string | null;
  readonly log: Logger;
}

type RouteHandler = (
  route: RemoteRoute,
) => RemoteAnswer | Promise<RemoteAnswer>;
const unknown: RemoteAnswer = {ok: false, code: 'unknown'};
const notReady: RemoteAnswer = {ok: false, code: 'not-ready'};
const unavailable: RemoteAnswer = {ok: false, code: 'unavailable'};

/** The data and live-command boundary of the remote API. */
export class RemoteApplication implements RemoteServerPort {
  private readonly handlers: Readonly<Record<string, RouteHandler>> = {
    version: () => ({
      ok: true,
      value: {...this.options.app, interfaceVersion: 1},
    }),
    commands: () => ({ok: true, value: remoteCommands}),
    status: () => ({ok: true, value: this.status()}),
    service: () => this.control({kind: 'service'}),
    command: route => this.command(route),
    item: route => this.item(route),
    macros: route => this.macros(route),
    props: route => this.props(route),
    timers: route => this.timers(route),
    messages: route => this.messages(route),
    screens: () => ({ok: true, value: this.status().screens}),
    screen: route => this.screen(route),
    stage: route =>
      this.dispatch({type: 'stage.message.set', text: route.body?.['text']}),
    'stage-clear': () => this.dispatch({type: 'stage.message.set', text: null}),
    audio: route => this.audio(route),
    clear: route =>
      this.dispatch({type: 'layer.clear.toggle', target: route.op}),
  };

  constructor(private readonly options: RemoteOptions) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    const stopLive = this.options.store.subscribe(listener);
    const stopSettings = this.options.settings.subscribe(listener);
    const tick = setInterval(() => {
      if (Object.keys(this.options.store.state.timers ?? {}).length > 0) {
        listener();
      }
    }, 1000);
    return () => {
      stopLive();
      stopSettings();
      clearInterval(tick);
    };
  };
  readonly info = (client: string, route: string, outcome: string): void =>
    this.options.log.info('remote request', {client, route, outcome});
  readonly warn = (client: string, route: string): void =>
    this.options.log.warn('malformed remote request', {client, route});
  readonly status = () => {
    const screens = this.options.settings.get('screens');
    const timers = this.options.settings.get('timers');
    return buildRemoteStatus(
      this.options.store.state,
      {
        screens: screens.name === 'screens' ? screens.value.screens : [],
        timers: timers.name === 'timers' ? timers.value.timers : [],
        audioTitle: this.options.audioTitle(),
      },
      {wall: Date.now(), timer: this.options.store.timerNow()},
    );
  };

  /** Dispatches a validated route to its own handler. */
  async handle(route: RemoteRoute): Promise<RemoteAnswer> {
    const handler = Object.hasOwn(this.handlers, route.name)
      ? this.handlers[route.name]
      : undefined;
    return handler === undefined
      ? {ok: false, code: 'bad-request'}
      : handler(route);
  }

  /** Runs an allowed shortcut in the control window. */
  private async command({id}: RemoteRoute): Promise<RemoteAnswer> {
    if (!remoteCommands.some(command => command.id === id)) return unknown;
    return this.control({kind: 'command', ...(id === undefined ? {} : {id})});
  }

  /** Shows one service item and its requested slide. */
  private async item({id, body}: RemoteRoute): Promise<RemoteAnswer> {
    return this.control({
      kind: 'item',
      ...(id === undefined ? {} : {id}),
      ...(typeof body?.['slide'] === 'number' ? {slide: body['slide']} : {}),
    });
  }

  /** Forwards a request and preserves the control window's refusal reason. */
  private async control(
    request: Omit<RemoteControlRequest, 'requestId'>,
  ): Promise<RemoteAnswer> {
    const reply = await this.options.bridge.ask(request);
    if (reply === null) return notReady;
    if (reply.result === 'unknown') return unknown;
    if (reply.result === 'unavailable') {
      return {
        ok: false,
        code: 'unavailable',
        ...(reply.reason === undefined ? {} : {message: reply.reason}),
      };
    }
    return {
      ok: true,
      ...(request.kind === 'service' ? {value: reply.items ?? []} : {}),
    };
  }

  /** Lists or runs a saved macro. */
  private async macros({id}: RemoteRoute): Promise<RemoteAnswer> {
    const doc = this.options.settings.get('macros');
    if (doc.name !== 'macros') return notReady;
    if (id === undefined) {
      return {
        ok: true,
        value: doc.value.macros.map(({id: key, name, color}) => ({
          id: key,
          name,
          color,
        })),
      };
    }
    return doc.value.macros.some(item => item.id === id)
      ? this.dispatch({type: 'macro.run', macroId: id})
      : unknown;
  }

  /** Lists or toggles a saved prop. */
  private async props({id}: RemoteRoute): Promise<RemoteAnswer> {
    const doc = this.options.settings.get('props');
    if (doc.name !== 'props') return notReady;
    if (id === undefined) {
      return {
        ok: true,
        value: doc.value.props.map(({id: key, name}) => ({id: key, name})),
      };
    }
    return doc.value.props.some(item => item.id === id)
      ? this.dispatch({type: 'prop.toggle', propId: id})
      : unknown;
  }

  /** Lists or controls a saved timer. */
  private async timers({id, op}: RemoteRoute): Promise<RemoteAnswer> {
    const doc = this.options.settings.get('timers');
    if (doc.name !== 'timers') return notReady;
    if (id === undefined) return {ok: true, value: doc.value.timers};
    return doc.value.timers.some(item => item.id === id)
      ? this.dispatch({type: `timer.${op}`, timerId: id})
      : unknown;
  }

  /** Lists messages or sends and clears one template. */
  private async messages({id, op}: RemoteRoute): Promise<RemoteAnswer> {
    const doc = this.options.settings.get('messages');
    if (doc.name !== 'messages') return notReady;
    if (id === undefined) return {ok: true, value: doc.value.templates};
    const template = doc.value.templates.find(item => item.id === id);
    if (template === undefined) return unknown;
    return op === 'show'
      ? this.showMessage(template)
      : this.clearMessage(template);
  }

  /** Sends a template only when it has no blanks to fill. */
  private async showMessage(template: MessageTemplate): Promise<RemoteAnswer> {
    if (messageBlankNames(template.text).length > 0) {
      return {
        ok: false,
        code: 'unavailable',
        message: '메시지의 빈칸을 먼저 입력해야 합니다.',
      };
    }
    return this.dispatch({
      type: 'message.send',
      text: template.text,
      targets: template.targets ?? 'all',
      duration: template.duration ?? null,
    });
  }

  /** Clears a message currently shown from this template. */
  private async clearMessage(template: MessageTemplate): Promise<RemoteAnswer> {
    const active = this.options.store.state.layers.message?.items?.find(
      item => item.text === template.text,
    );
    return active === undefined
      ? {
          ok: false,
          code: 'unavailable',
          message: '표시 중인 메시지가 없습니다.',
        }
      : this.dispatch({
          type: 'overlay.clear',
          target: {kind: 'message', messageId: active.messageId},
        });
  }
  /** Turns one known screen on or off. */
  private async screen({id, body}: RemoteRoute): Promise<RemoteAnswer> {
    const doc = this.options.settings.get('screens');
    if (doc.name !== 'screens') return notReady;
    if (!doc.value.screens.some(item => item.id === id)) return unknown;
    return this.dispatch({type: 'output.set', screenId: id, on: body?.['on']});
  }

  /** Runs the audio transport, asking 진행 for its selection when idle. */
  private async audio({op}: RemoteRoute): Promise<RemoteAnswer> {
    if (
      op === 'toggle' &&
      this.options.store.state.layers.audio?.playback === undefined
    ) {
      return this.control({kind: 'command', id: 'audio.playPause'});
    }
    return this.dispatch({type: `audio.${op}`});
  }

  /** Sends a validated live command and reports a refused reduction. */
  private async dispatch(command: unknown): Promise<RemoteAnswer> {
    const parsed = parseLiveCommand(command);
    if (!parsed.ok) return unavailable;
    const outcome = {skipped: false};
    try {
      await this.options.store.dispatchCommitted(
        parsed.value,
        error => this.options.log.error('remote live listener failed', error),
        () => {
          outcome.skipped = true;
        },
      );
      return outcome.skipped ? unavailable : {ok: true};
    } catch (error) {
      this.options.log.error('remote live command failed', error);
      return unavailable;
    }
  }
}
