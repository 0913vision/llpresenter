import {setTimeout as delay} from 'node:timers/promises';
import type {StudioAction, StudioPageContext} from './studioPage';
import type {StudioPageResult} from '@core/schema/youtube/studioProtocol';
import type {StudioChatStep} from '@core/schema/youtube/youtubeIpc';
import type {StudioTimeline} from './studioTimeline';
import type {StudioCdp} from './studioCdp';
import {
  REPLAY_SAVE_WAIT_MS,
  StudioSaveWatch,
  waitUntil,
} from './studioSaveWatch';

export const STUDIO_STEP_TIMEOUT_MS = 20_000;
const CHECK_INTERVAL_MS = 100;
const DESCRIBE_TIMEOUT_MS = 3000;
const NETWORK_ENABLE_TIMEOUT_MS = 1000;

export interface StudioPage {
  readonly network?: Pick<
    StudioCdp,
    'enableNetwork' | 'disableNetwork' | 'onNetworkEvent'
  >;
  navigate(signal: AbortSignal): Promise<void>;
  reload(signal: AbortSignal): Promise<void>;
  act(
    action: StudioAction,
    signal: AbortSignal,
    context?: StudioPageContext,
  ): Promise<StudioPageResult>;
}

export type StudioSettingResult<Verified extends 'on' | 'off' | 'paused'> =
  | {readonly status: Verified}
  | {readonly status: 'signed-out'}
  | {
      readonly status: 'failed';
      readonly step: StudioChatStep;
      readonly detail?: string | undefined;
      readonly screenshot?: string | undefined;
    };

export interface StudioSettingsResult {
  readonly chat: StudioSettingResult<'on' | 'off'>;
  readonly comments: StudioSettingResult<'on' | 'off' | 'paused'>;
  readonly replay: StudioSettingResult<'on' | 'off'>;
}

export interface StudioSettings {
  readonly comments: boolean;
  readonly unlistReplay: boolean;
}

type StudioSetting = 'studioChat' | 'studioComments' | 'studioReplay';
export type StudioProgress = (
  setting: StudioSetting,
  step: StudioChatStep,
) => void;

export type StudioResult = (
  ...args:
    | [setting: 'studioChat', result: StudioSettingsResult['chat']]
    | [setting: 'studioComments', result: StudioSettingsResult['comments']]
    | [setting: 'studioReplay', result: StudioSettingsResult['replay']]
) => void;

interface StudioRun {
  readonly timeout?: number;
  readonly progress?: StudioProgress | undefined;
  readonly result?: StudioResult | undefined;
  readonly timeline?: StudioTimeline | undefined;
  readonly waitForApiSetup?: (() => Promise<void>) | undefined;
  readonly captureFailure?:
    | ((
        step: StudioChatStep,
        signal: AbortSignal,
      ) => Promise<string | undefined>)
    | undefined;
}

type SwitchValue = 'on' | 'off';
type StudioFailure = Exclude<
  StudioSettingResult<never>,
  {status: 'signed-out'}
>;
interface EditResult {
  readonly changed: boolean;
  readonly failure?: StudioFailure;
}

type DialogSave = 'toast' | 'request' | 'missing';
interface DialogEdit {
  readonly chatChanged: boolean;
  readonly comments: EditResult;
}

class StudioSignedOut extends Error {}

async function waitForPage(
  page: StudioPage,
  action: StudioAction,
  {
    signal,
    previousDocument,
  }: {
    signal: AbortSignal;
    previousDocument?: number | undefined;
  },
): Promise<StudioPageResult> {
  for (;;) {
    signal.throwIfAborted();
    const reply = await page.act(action, signal, {previousDocument});
    if (reply.state === 'signed-out') throw new StudioSignedOut();
    if (
      reply.state !== 'waiting' &&
      (previousDocument === undefined || reply.document !== previousDocument)
    ) {
      return reply;
    }
    await delay(CHECK_INTERVAL_MS, undefined, {signal});
  }
}

class SettingsRun {
  private step: StudioChatStep = 'load';
  private previousDocument: number | undefined;
  private readingBack = false;
  private document = 0;
  private readonly timeout: number;
  private readonly comments: SwitchValue;
  private readonly replay: SwitchValue;
  private readonly outcomes: {
    studioChat?: StudioSettingsResult['chat'];
    studioComments?: StudioSettingsResult['comments'];
    studioReplay?: StudioSettingsResult['replay'];
  } = {};

  constructor(
    private readonly page: StudioPage,
    private readonly signal: AbortSignal,
    private readonly run: StudioRun & {settings?: StudioSettings},
  ) {
    this.timeout = run.timeout ?? STUDIO_STEP_TIMEOUT_MS;
    this.comments = run.settings?.comments ? 'on' : 'off';
    this.replay = run.settings?.unlistReplay ? 'on' : 'off';
  }

  private deadline(timeout = this.timeout): AbortSignal {
    return AbortSignal.any([this.signal, AbortSignal.timeout(timeout)]);
  }

  private time<T>(name: string, work: () => Promise<T>): Promise<T> {
    return this.run.timeline ? this.run.timeline.time(name, work) : work();
  }

  private wait(action: StudioAction, signal = this.deadline()) {
    return this.time(this.readingBack ? `readBack.${action}` : action, () =>
      waitForPage(this.page, action, {
        signal,
        previousDocument: this.previousDocument,
      }),
    );
  }

  private report(step: StudioChatStep, ...settings: StudioSetting[]): void {
    this.step = step;
    for (const setting of settings) {
      if (!this.outcomes[setting]) this.run.progress?.(setting, step);
    }
  }

  private settle(...args: Parameters<StudioResult>): void {
    const [setting, result] = args;
    if (this.outcomes[setting]) return;
    if (setting === 'studioComments') this.outcomes.studioComments = result;
    else this.outcomes[setting] = result;
    this.run.result?.(...args);
  }

  private finish(result: StudioSettingsResult): StudioSettingsResult {
    this.settle('studioChat', result.chat);
    this.settle('studioComments', result.comments);
    this.settle('studioReplay', result.replay);
    return {
      chat: this.outcomes.studioChat ?? result.chat,
      comments: this.outcomes.studioComments ?? result.comments,
      replay: this.outcomes.studioReplay ?? result.replay,
    };
  }

  private async failure(
    describe: 'describe' | 'describeReplay' = 'describe',
  ): Promise<StudioFailure> {
    this.signal.throwIfAborted();
    const step = this.step;
    const screenshot = await this.run.captureFailure?.(
      step,
      this.deadline(DESCRIBE_TIMEOUT_MS),
    );
    const result = {
      status: 'failed' as const,
      step,
      ...(screenshot && {screenshot}),
    };
    try {
      const {detail} = await this.time(describe, () =>
        this.page.act(describe, this.deadline(DESCRIBE_TIMEOUT_MS)),
      );
      return {...result, detail};
    } catch {
      this.signal.throwIfAborted();
      return {...result, detail: undefined};
    }
  }

  private async dialogToast(signal: AbortSignal): Promise<'toast' | 'missing'> {
    return this.time('dialogToast', async () => {
      try {
        return (await waitForPage(this.page, 'saved', {signal})).state ===
          'done'
          ? 'toast'
          : 'missing';
      } catch (error) {
        if (error instanceof StudioSignedOut) throw error;
        this.signal.throwIfAborted();
        return 'missing';
      }
    });
  }

  private async readReplayBeforeDialog(): Promise<void> {
    this.report('replay', 'studioReplay');
    const before = await this.readSetting(
      async () => (await this.wait('readReplay')).state,
      isSwitchValue,
      'describeReplay',
    );
    if (!isSwitchValue(before.status) || before.status === this.replay) {
      this.settle('studioReplay', before);
    }
  }

  private async saveReplay(clickedAt: number): Promise<void> {
    this.report('save', 'studioReplay');
    const remaining = Math.max(
      0,
      Math.ceil(clickedAt + REPLAY_SAVE_WAIT_MS - performance.now()),
    );
    try {
      const reply = await this.time('saveReplay', () =>
        this.page.act('saveReplay', this.deadline(remaining)),
      );
      if (reply.state === 'signed-out') throw new StudioSignedOut();
    } catch (error) {
      if (error instanceof StudioSignedOut) throw error;
      this.signal.throwIfAborted();
    }
  }

  private async withSaveWatch<T>(
    scope: 'dialog' | 'replay',
    work: (save?: StudioSaveWatch) => Promise<T>,
  ): Promise<T> {
    const {network} = this.page;
    if (!network) return work();
    using save = new StudioSaveWatch(scope);
    network.onNetworkEvent(event => save.receive(event), save.signal);
    let enabled = false;
    try {
      await network.enableNetwork(this.deadline(NETWORK_ENABLE_TIMEOUT_MS));
      enabled = true;
    } catch {
      await network.disableNetwork(
        AbortSignal.timeout(NETWORK_ENABLE_TIMEOUT_MS),
      );
      this.signal.throwIfAborted();
      this.run.timeline?.mark(`${scope} network unavailable`);
    }
    if (!enabled) return await work();
    try {
      return await work(save);
    } finally {
      await network.disableNetwork(
        AbortSignal.timeout(NETWORK_ENABLE_TIMEOUT_MS),
      );
    }
  }

  private async writeReplay(save?: StudioSaveWatch): Promise<boolean> {
    this.readingBack = false;
    this.report('replay', 'studioReplay');
    const {clickedAt} = await this.wait(
      this.replay === 'on' ? 'enableReplay' : 'disableReplay',
    );
    const started =
      clickedAt === undefined
        ? performance.now()
        : clickedAt - performance.timeOrigin;
    await this.saveReplay(started);
    return this.time('replaySaveGrace', async () => {
      if (save && clickedAt !== undefined) {
        return save.wait(started, this.signal, this.run.timeline);
      }
      await waitUntil(started + REPLAY_SAVE_WAIT_MS, this.signal);
      this.run.timeline?.mark('replay save: 8 s');
      return false;
    });
  }

  private async readReplayAfterReload() {
    await this.reload('studioReplay');
    this.report('verify', 'studioReplay');
    return (await this.wait('readReplay')).state;
  }

  private async applyReplay(): Promise<StudioSettingsResult['replay']> {
    this.report('replay', 'studioReplay');
    try {
      await this.wait('closeDialog');
      const early = await this.withSaveWatch('replay', save =>
        this.writeReplay(save),
      );
      const state = await this.readReplayAfterReload();
      if (state === this.replay) return {status: this.replay};
      if (early && isSwitchValue(state)) {
        this.run.timeline?.mark('replay retry');
        await this.writeReplay();
        if ((await this.readReplayAfterReload()) === this.replay) {
          return {status: this.replay};
        }
      }
    } catch (error) {
      if (error instanceof StudioSignedOut) throw error;
    }
    return this.failure('describeReplay');
  }

  private async readComments() {
    this.report('details', 'studioComments');
    await this.wait('details');
    this.report('comments', 'studioComments');
    return (await this.wait('readComments')).state;
  }

  private async editComments(): Promise<EditResult> {
    try {
      const before = await this.readComments();
      if (before === this.comments) {
        await this.wait('closeComments');
        return {changed: false};
      }
      if (before !== 'on' && before !== 'off' && before !== 'paused') {
        return {changed: false, failure: await this.failure()};
      }
      await this.wait(
        this.comments === 'on' ? 'enableComments' : 'disableComments',
      );
      return {changed: true};
    } catch (error) {
      if (error instanceof StudioSignedOut) throw error;
      return {changed: false, failure: await this.failure()};
    }
  }

  private async readChat() {
    this.report('customize', 'studioChat');
    await this.wait('customize');
    this.report(this.readingBack ? 'verify' : 'chat', 'studioChat');
    return (await this.wait('read')).state;
  }

  private async readSetting<Status extends SwitchValue | 'paused'>(
    read: () => Promise<string>,
    valid: (value: string) => value is Status,
    describe?: 'describeReplay',
  ): Promise<StudioSettingResult<Status>> {
    try {
      const status = await read();
      if (valid(status)) return {status};
    } catch (error) {
      if (error instanceof StudioSignedOut) throw error;
    }
    return this.failure(describe);
  }

  async read(): Promise<StudioSettingsResult> {
    try {
      await this.openRoom();
      this.report('replay', 'studioReplay');
      const replay = await this.readSetting(
        async () => (await this.wait('readReplay')).state,
        isSwitchValue,
        'describeReplay',
      );
      this.settle('studioReplay', replay);
      this.report('edit', 'studioChat', 'studioComments');
      await this.wait('open');
      await this.wait('dialog');
      const comments = await this.readSetting(async () => {
        const status = await this.readComments();
        if (isCommentValue(status)) {
          this.settle('studioComments', {status});
        }
        await this.wait('closeComments');
        return status;
      }, isCommentValue);
      this.settle('studioComments', comments);
      const chat = await this.readSetting(() => this.readChat(), isSwitchValue);
      return this.finish({chat, comments, replay});
    } catch (error) {
      return this.finishFailure(error);
    }
  }

  private async openRoom() {
    this.report('load', 'studioChat', 'studioComments', 'studioReplay');
    await this.time('navigate', () => this.page.navigate(this.deadline()));
    this.document = (await this.wait('ready')).document;
  }

  private async failedOutcome(error: unknown) {
    return error instanceof StudioSignedOut
      ? ({status: 'signed-out'} as const)
      : await this.failure();
  }

  private async finishFailure(error: unknown): Promise<StudioSettingsResult> {
    const outcome = await this.failedOutcome(error);
    return this.finish({chat: outcome, comments: outcome, replay: outcome});
  }

  private async verifyComments(
    source: DialogSave,
  ): Promise<StudioSettingsResult['comments'] | undefined> {
    try {
      const after = await this.readComments();
      await this.wait('closeComments');
      if (after === this.comments) return {status: this.comments};
      if (source === 'request' && isCommentValue(after)) return undefined;
      return await this.failure();
    } catch (error) {
      if (error instanceof StudioSignedOut) throw error;
      return this.failure();
    }
  }

  private async reload(...settings: StudioSetting[]): Promise<void> {
    this.report('reload', ...settings);
    this.readingBack = true;
    this.previousDocument = this.document;
    await this.time('reload', () => this.page.reload(this.deadline()));
    this.document = (await this.wait('ready')).document;
  }

  private async editDialog(): Promise<DialogEdit> {
    this.report('edit', 'studioChat', 'studioComments');
    await this.wait('open');
    await this.wait('dialog');
    const comments = await this.editComments();
    const before = await this.readChat();
    if (before !== 'on' && before !== 'off') {
      throw new Error('Unknown Studio chat state');
    }
    const chatChanged = before === 'on';
    if (chatChanged) await this.wait('disable');
    return {chatChanged, comments};
  }

  private async waitForDialogSave(signal: AbortSignal) {
    this.report('save', 'studioChat', 'studioComments');
    return this.withSaveWatch('dialog', async save => {
      const {clickedAt} = await this.wait('save');
      const toast = this.dialogToast(
        AbortSignal.any([this.deadline(), signal]),
      );
      if (!save || clickedAt === undefined) {
        return {source: await toast, toast};
      }
      const started = clickedAt - performance.timeOrigin;
      const requestWait = new AbortController();
      try {
        const source = await Promise.race([
          toast,
          this.waitForDialogClose(save, started, requestWait.signal),
        ]);
        if (this.run.timeline) save.recordDialog(started, this.run.timeline);
        return {source, toast};
      } finally {
        requestWait.abort();
      }
    });
  }

  private async waitForDialogClose(
    save: StudioSaveWatch,
    started: number,
    signal: AbortSignal,
  ): Promise<'request'> {
    await save.waitForDialogRequest(started, signal);
    await this.wait('dialogClosedBeforeToast', signal);
    return 'request';
  }

  private settleUnchanged(dialog: DialogEdit): void {
    if (!dialog.comments.changed) {
      this.settle(
        'studioComments',
        dialog.comments.failure ?? {status: this.comments},
      );
    }
    if (!dialog.chatChanged) this.settle('studioChat', {status: 'off'});
  }

  private async verifyDialog(source: DialogSave): Promise<void> {
    this.readingBack = true;
    this.report('verify', 'studioChat', 'studioComments');
    await this.wait('open');
    await this.wait('dialog');
    if (!this.outcomes.studioChat) {
      const after = await this.readChat();
      if (after === 'off') this.settle('studioChat', {status: 'off'});
      else if (source !== 'request' || after !== 'on') {
        this.settle('studioChat', await this.failure());
      }
    }
    if (!this.outcomes.studioComments) {
      const comments = await this.verifyComments(source);
      if (comments) this.settle('studioComments', comments);
    }
  }

  private async saveAndVerifyDialog(dialog: DialogEdit): Promise<void> {
    const listeners = new AbortController();
    try {
      const {source, toast} = await this.waitForDialogSave(listeners.signal);
      if (source === 'missing') {
        await this.reload('studioChat', 'studioComments');
      } else {
        this.run.timeline?.mark(`dialog save: ${source}`);
        this.settleUnchanged(dialog);
      }
      await this.verifyDialog(source);
      if (
        source !== 'request' ||
        (this.outcomes.studioChat && this.outcomes.studioComments)
      ) {
        return;
      }
      await this.wait('closeDialog');
      const confirmed = await toast;
      this.run.timeline?.mark('dialog retry');
      if (confirmed === 'missing') {
        await this.reload('studioChat', 'studioComments');
      }
      await this.verifyDialog(confirmed);
    } finally {
      listeners.abort();
    }
  }

  private async applyDialog(): Promise<{
    chat: StudioSettingsResult['chat'];
    comments: StudioSettingsResult['comments'];
    replayFailure?: StudioSettingsResult['replay'];
  }> {
    try {
      const dialog = await this.editDialog();
      if (dialog.chatChanged || dialog.comments.changed) {
        await this.saveAndVerifyDialog(dialog);
      } else {
        this.settleUnchanged(dialog);
        this.readingBack = true;
      }
      const {studioChat: chat, studioComments: comments} = this.outcomes;
      if (!chat || !comments) {
        throw new Error('Incomplete Studio dialog verification');
      }
      return {chat, comments};
    } catch (error) {
      const outcome = await this.failedOutcome(error);
      this.settle('studioChat', outcome);
      this.settle('studioComments', outcome);
      return {
        chat: this.outcomes.studioChat ?? outcome,
        comments: this.outcomes.studioComments ?? outcome,
        ...((outcome.status === 'signed-out' || this.step === 'reload') && {
          replayFailure: outcome,
        }),
      };
    }
  }

  async apply(): Promise<StudioSettingsResult> {
    try {
      if (this.run.waitForApiSetup) {
        await this.time('waitForApiSetup', this.run.waitForApiSetup);
      }
      this.signal.throwIfAborted();
      await this.openRoom();
      await this.readReplayBeforeDialog();
      const dialog = await this.applyDialog();
      this.readingBack = false;
      const replay =
        this.outcomes.studioReplay ??
        dialog.replayFailure ??
        (await this.applyReplay());
      return this.finish({
        chat: dialog.chat,
        comments: dialog.comments,
        replay,
      });
    } catch (error) {
      return this.finishFailure(error);
    }
  }
}

function isSwitchValue(value: string): value is SwitchValue {
  return value === 'on' || value === 'off';
}

function isCommentValue(value: string): value is SwitchValue | 'paused' {
  return isSwitchValue(value) || value === 'paused';
}

/** Applies the control room replay switch and saves chat and comments together. */
export function applyStudioSettings(
  page: StudioPage,
  signal: AbortSignal,
  run: StudioRun & StudioSettings,
): Promise<StudioSettingsResult> {
  return new SettingsRun(page, signal, {...run, settings: run}).apply();
}

/** Reads the three switches in one visit to the control room. */
export function readStudioSettings(
  page: StudioPage,
  signal: AbortSignal,
  run: StudioRun,
): Promise<StudioSettingsResult> {
  return new SettingsRun(page, signal, run).read();
}

export async function probeStudioAccount(
  page: StudioPage,
  signal: AbortSignal,
): Promise<boolean> {
  const deadline = AbortSignal.any([
    signal,
    AbortSignal.timeout(STUDIO_STEP_TIMEOUT_MS),
  ]);
  try {
    await page.navigate(deadline);
    return (
      (await waitForPage(page, 'account', {signal: deadline})).state === 'done'
    );
  } catch (error) {
    if (error instanceof StudioSignedOut) return false;
    throw error;
  }
}
