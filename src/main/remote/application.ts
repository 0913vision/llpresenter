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

const unknown: RemoteAnswer = {ok: false, code: 'unknown'};
const notReady: RemoteAnswer = {ok: false, code: 'not-ready'};
const unavailable: RemoteAnswer = {ok: false, code: 'unavailable'};

/** The data and live-command boundary of the remote API. */
export class RemoteApplication implements RemoteServerPort {
  constructor(private readonly options: RemoteOptions) {}

  get diagnostics(): Logger {
    return this.options.log;
  }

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
    switch (route.kind) {
      case 'version':
        return {ok: true, value: {...this.options.app, interfaceVersion: 1}};
      case 'commands':
        return {ok: true, value: remoteCommands};
      case 'command':
        return this.command(route.id);
      case 'service':
        return this.control({kind: 'service'});
      case 'item':
        return this.control(route);
      case 'macros':
        return this.listMacros();
      case 'macro':
        return this.runMacro(route.id);
      case 'props':
        return this.listProps();
      case 'prop':
        return this.toggleProp(route.id);
      case 'timers':
        return this.listTimers();
      case 'timer':
        return this.timer(route);
      case 'messages':
        return this.listMessages();
      case 'message':
        return this.message(route);
      case 'stage':
        return this.dispatch({type: 'stage.message.set', text: route.text});
      case 'stage-clear':
        return this.dispatch({type: 'stage.message.set', text: null});
      case 'audio':
        return this.audio(route);
      case 'clear':
        return this.dispatch({type: 'layer.clear.toggle', target: route.layer});
      case 'screens':
        return {ok: true, value: this.status().screens};
      case 'screen':
        return this.screen(route);
      case 'status':
        return {ok: true, value: this.status()};
      case 'updates':
        // NOTE(0913vision): The HTTP server answers the updates stream directly.
        return {ok: false, code: 'bad-request'};
    }
  }

  /** Runs an allowed shortcut in the control window. */
  private async command(id: string): Promise<RemoteAnswer> {
    if (!remoteCommands.some(command => command.id === id)) return unknown;
    return this.control({kind: 'command', id});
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

  /** Lists saved macros with their display names and colors. */
  private listMacros(): RemoteAnswer {
    const doc = this.options.settings.get('macros');
    if (doc.name !== 'macros') return notReady;
    return {
      ok: true,
      value: doc.value.macros.map(({id, name, color}) => ({id, name, color})),
    };
  }

  /** Runs one saved macro. */
  private async runMacro(id: string): Promise<RemoteAnswer> {
    const doc = this.options.settings.get('macros');
    if (doc.name !== 'macros') return notReady;
    return doc.value.macros.some(item => item.id === id)
      ? this.dispatch({type: 'macro.run', macroId: id})
      : unknown;
  }

  /** Lists saved props with their display names. */
  private listProps(): RemoteAnswer {
    const doc = this.options.settings.get('props');
    if (doc.name !== 'props') return notReady;
    return {ok: true, value: doc.value.props.map(({id, name}) => ({id, name}))};
  }

  /** Toggles one saved prop. */
  private async toggleProp(id: string): Promise<RemoteAnswer> {
    const doc = this.options.settings.get('props');
    if (doc.name !== 'props') return notReady;
    return doc.value.props.some(item => item.id === id)
      ? this.dispatch({type: 'prop.toggle', propId: id})
      : unknown;
  }

  /** Lists saved timer definitions. */
  private listTimers(): RemoteAnswer {
    const doc = this.options.settings.get('timers');
    return doc.name === 'timers'
      ? {ok: true, value: doc.value.timers}
      : notReady;
  }

  /** Starts, pauses, or resets one saved timer. */
  private async timer({
    id,
    op,
  }: Extract<RemoteRoute, {kind: 'timer'}>): Promise<RemoteAnswer> {
    const doc = this.options.settings.get('timers');
    if (doc.name !== 'timers') return notReady;
    return doc.value.timers.some(item => item.id === id)
      ? this.dispatch({type: `timer.${op}`, timerId: id})
      : unknown;
  }

  /** Lists saved message templates. */
  private listMessages(): RemoteAnswer {
    const doc = this.options.settings.get('messages');
    return doc.name === 'messages'
      ? {ok: true, value: doc.value.templates}
      : notReady;
  }

  /** Shows or clears a message from one saved template. */
  private async message({
    id,
    op,
  }: Extract<RemoteRoute, {kind: 'message'}>): Promise<RemoteAnswer> {
    const doc = this.options.settings.get('messages');
    if (doc.name !== 'messages') return notReady;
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
        message: '메시지의 빈칸을 채우십시오.',
      };
    }
    return this.dispatch({
      type: 'message.send',
      templateId: template.id,
      text: template.text,
      targets: template.targets ?? 'all',
      duration: template.duration ?? null,
    });
  }

  /** Clears a message currently shown from this template. */
  private async clearMessage(template: MessageTemplate): Promise<RemoteAnswer> {
    const active =
      this.options.store.state.layers.message?.items?.filter(
        item => item.templateId === template.id,
      ) ?? [];
    const commands = active.map(item => ({
      type: 'overlay.clear',
      target: {kind: 'message', messageId: item.messageId},
    }));
    return commands.length === 0
      ? {
          ok: false,
          code: 'unavailable',
          message: '표시 중인 메시지가 없습니다.',
        }
      : this.dispatch(
          commands.length === 1 ? commands[0] : {type: 'live.batch', commands},
        );
  }
  /** Turns one known screen on or off. */
  private async screen({
    id,
    on,
  }: Extract<RemoteRoute, {kind: 'screen'}>): Promise<RemoteAnswer> {
    const doc = this.options.settings.get('screens');
    if (doc.name !== 'screens') return notReady;
    if (!doc.value.screens.some(item => item.id === id)) return unknown;
    return this.dispatch({type: 'output.set', screenId: id, on});
  }

  /** Runs the audio transport, asking 진행 for its selection when idle. */
  private async audio({
    op,
  }: Extract<RemoteRoute, {kind: 'audio'}>): Promise<RemoteAnswer> {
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
        {...parsed.value, input: 'remote'},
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
