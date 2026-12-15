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
  readonly captureFailure?: StudioFailureCapture | undefined;
  readonly savesDone?: (() => void) | undefined;
}

type StudioFailureCapture = (
  step: StudioChatStep,
  signal: AbortSignal,
  tab?: 'dialog' | 'replay',
) => Promise<string | undefined>;

type DialogSettingsResult = Pick<StudioSettingsResult, 'chat' | 'comments'>;

type SwitchValue = 'on' | 'off';
type ReplayWrite = 'unchanged' | 'early' | 'waited';
type StudioFailure = Exclude<
  StudioSettingResult<never>,
  {status: 'signed-out'}
>;
interface EditResult {
  readonly changed: boolean;
  readonly failure?: StudioFailure;
}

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
    signal.throwIfAborted();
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
  private replayNetworkDisabled = true;
  private tab: 'dialog' | 'replay' | undefined;
  private savesDone: (() => void) | undefined;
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
    this.savesDone = run.savesDone;
  }

  private deadline(timeout = this.timeout): AbortSignal {
    return AbortSignal.any([this.signal, AbortSignal.timeout(timeout)]);
  }

  private get timing() {
    const {timeline} = this.run;
    return this.tab ? timeline?.scoped(this.tab) : timeline;
  }

  private time<T>(name: string, work: () => Promise<T>): Promise<T> {
    return this.timing?.time(name, work) ?? work();
  }

  private finishSaves(): void {
    const done = this.savesDone;
    this.savesDone = undefined;
    done?.();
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
      this.tab,
    );
    const result = {
      status: 'failed' as const,
      step,
      ...(screenshot && {screenshot}),
    };
    this.signal.throwIfAborted();
    if (!this.replayNetworkDisabled) return result;
    try {
      const {detail} = await this.time(describe, () =>
        this.page.act(describe, this.deadline(DESCRIBE_TIMEOUT_MS)),
      );
      this.signal.throwIfAborted();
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

  private async writeReplayWithWatch(): Promise<ReplayWrite> {
    const {network} = this.page;
    if (!network) return this.writeReplay();
    using save = new StudioSaveWatch();
    network.onNetworkEvent(event => save.receive(event), save.signal);
    const disable = async () => {
      try {
        await network.disableNetwork(
          AbortSignal.timeout(NETWORK_ENABLE_TIMEOUT_MS),
        );
        return true;
      } catch {
        this.timing?.mark('replay network disable failed');
        return false;
      }
    };
    this.replayNetworkDisabled = false;
    try {
      await network.enableNetwork(this.deadline(NETWORK_ENABLE_TIMEOUT_MS));
    } catch {
      this.replayNetworkDisabled = await disable();
      this.signal.throwIfAborted();
      this.timing?.mark('replay network unavailable');
      return this.replayNetworkDisabled ? await this.writeReplay() : 'waited';
    }
    try {
      return await this.writeReplay(save);
    } finally {
      this.replayNetworkDisabled = await disable();
    }
  }

  private async writeReplay(save?: StudioSaveWatch): Promise<ReplayWrite> {
    this.readingBack = false;
    this.report('replay', 'studioReplay');
    const {clickedAt} = await this.wait(
      this.replay === 'on' ? 'enableReplay' : 'disableReplay',
    );
    if (clickedAt === undefined) return 'unchanged';
    const started = clickedAt - performance.timeOrigin;
    await this.saveReplay(started);
    return this.time('replaySaveGrace', async () => {
      if (save) {
        return (await save.wait(started, this.signal, this.timing))
          ? 'early'
          : 'waited';
      }
      await waitUntil(started + REPLAY_SAVE_WAIT_MS, this.signal);
      this.timing?.mark('replay save: 8 s');
      return 'waited';
    });
  }

  private async readReplayAfterReload() {
    await this.reload('studioReplay');
    this.report('verify', 'studioReplay');
    return (await this.wait('readReplay')).state;
  }

  private async changeReplay(): Promise<boolean> {
    const write = await this.writeReplayWithWatch();
    if (!this.replayNetworkDisabled) return false;
    if (write === 'unchanged') return true;
    // NOTE(0913vision): The early read can trigger another save, so keep the thumbnail waiting.
    const state = await this.readReplayAfterReload();
    if (state === this.replay) return true;
    if (write !== 'early' || !isSwitchValue(state)) return false;
    this.timing?.mark('replay retry');
    if ((await this.writeReplay()) === 'unchanged') return true;
    return (await this.readReplayAfterReload()) === this.replay;
  }

  private async applyReplay(): Promise<StudioSettingsResult['replay']> {
    let verified = false;
    this.readingBack = false;
    this.report('replay', 'studioReplay');
    try {
      await this.wait('closeDialog');
      verified = await this.changeReplay();
    } catch (error) {
      if (error instanceof StudioSignedOut) throw error;
    }
    this.finishSaves();
    return verified
      ? {status: this.replay}
      : await this.failure('describeReplay');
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
      await this.openRoom('studioChat', 'studioComments', 'studioReplay');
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

  private async openRoom(...settings: StudioSetting[]) {
    this.report('load', ...settings);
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

  private async verifyComments(): Promise<StudioSettingsResult['comments']> {
    try {
      const after = await this.readComments();
      await this.wait('closeComments');
      if (after === this.comments) return {status: this.comments};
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

  private settleUnchanged(dialog: DialogEdit): void {
    if (!dialog.comments.changed) {
      this.settle(
        'studioComments',
        dialog.comments.failure ?? {status: this.comments},
      );
    }
    if (!dialog.chatChanged) this.settle('studioChat', {status: 'off'});
  }

  private async verifyDialog(): Promise<void> {
    this.readingBack = true;
    this.report('verify', 'studioChat', 'studioComments');
    await this.wait('open');
    await this.wait('dialog');
    if (!this.outcomes.studioChat) {
      const after = await this.readChat();
      if (after === 'off') this.settle('studioChat', {status: 'off'});
      else this.settle('studioChat', await this.failure());
    }
    if (!this.outcomes.studioComments) {
      this.settle('studioComments', await this.verifyComments());
    }
  }

  private async saveAndVerifyDialog(dialog: DialogEdit): Promise<void> {
    this.report('save', 'studioChat', 'studioComments');
    await this.wait('save');
    const source = await this.dialogToast(this.deadline());
    if (source === 'missing') {
      await this.reload('studioChat', 'studioComments');
    } else {
      this.timing?.mark('dialog save: toast');
      this.settleUnchanged(dialog);
    }
    await this.verifyDialog();
  }

  private finishDialog(
    outcome: StudioFailure | {status: 'signed-out'},
  ): DialogSettingsResult {
    this.settle('studioChat', outcome);
    this.settle('studioComments', outcome);
    return {
      chat: this.outcomes.studioChat ?? outcome,
      comments: this.outcomes.studioComments ?? outcome,
    };
  }

  private async applyDialog(): Promise<DialogSettingsResult> {
    try {
      const dialog = await this.editDialog();
      if (dialog.chatChanged || dialog.comments.changed) {
        await this.saveAndVerifyDialog(dialog);
      } else {
        this.settleUnchanged(dialog);
      }
      const {studioChat: chat, studioComments: comments} = this.outcomes;
      if (!chat || !comments) {
        throw new Error('Incomplete Studio dialog verification');
      }
      return {chat, comments};
    } catch (error) {
      if (error instanceof StudioSignedOut || this.step === 'reload') {
        throw error;
      }
      return this.finishDialog(await this.failure());
    }
  }

  async apply(): Promise<StudioSettingsResult> {
    try {
      this.tab = 'dialog';
      await this.openRoom('studioChat', 'studioComments', 'studioReplay');
      this.tab = 'replay';
      await this.readReplayBeforeDialog();
      this.tab = 'dialog';
      const dialog = await this.applyDialog();
      this.tab = 'replay';
      const replay = this.outcomes.studioReplay ?? (await this.applyReplay());
      return this.finish({...dialog, replay});
    } catch (error) {
      return await this.finishFailure(error);
    } finally {
      this.finishSaves();
    }
  }
}

function isSwitchValue(value: string): value is SwitchValue {
  return value === 'on' || value === 'off';
}

function isCommentValue(value: string): value is SwitchValue | 'paused' {
  return isSwitchValue(value) || value === 'paused';
}

/** Applies dialog settings before changing the replay switch in the same tab. */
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
