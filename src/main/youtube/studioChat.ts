import {setTimeout as delay} from 'node:timers/promises';
import type {StudioAction, StudioPageContext} from './studioPage';
import type {StudioPageResult} from '@core/schema/youtube/studioProtocol';
import type {StudioChatStep} from '@core/schema/youtube/youtubeIpc';
import type {StudioTimeline} from './studioTimeline';
import type {StudioCdp} from './studioCdp';
import {
  REPLAY_SAVE_WAIT_MS,
  StudioReplaySave,
  waitUntil,
} from './studioReplaySave';

export const STUDIO_STEP_TIMEOUT_MS = 20_000;
const CHECK_INTERVAL_MS = 100;
const DESCRIBE_TIMEOUT_MS = 3000;
const NETWORK_ENABLE_TIMEOUT_MS = 1000;

export interface StudioPage {
  readonly network?: Pick<StudioCdp, 'enableNetwork' | 'onNetworkEvent'>;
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

  private async dialogToast(): Promise<boolean> {
    return this.time('dialogToast', async () => {
      try {
        return (
          (await waitForPage(this.page, 'saved', {signal: this.deadline()}))
            .state === 'done'
        );
      } catch (error) {
        if (error instanceof StudioSignedOut) throw error;
        this.signal.throwIfAborted();
        return false;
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

  private async watchReplaySave(): Promise<StudioReplaySave | undefined> {
    const {network} = this.page;
    if (!network) return;
    const save = new StudioReplaySave();
    try {
      network.onNetworkEvent(event => save.receive(event), save.signal);
      await network.enableNetwork(this.deadline(NETWORK_ENABLE_TIMEOUT_MS));
      return save;
    } catch {
      save[Symbol.dispose]();
      this.signal.throwIfAborted();
      this.run.timeline?.mark('replay network unavailable');
      return undefined;
    }
  }

  private async writeReplay(save?: StudioReplaySave): Promise<boolean> {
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
      let early: boolean;
      {
        using save = await this.watchReplaySave();
        early = await this.writeReplay(save);
      }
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

  private async verifyComments(): Promise<StudioSettingsResult['comments']> {
    try {
      const after = await this.readComments();
      await this.wait('closeComments');
      return after === this.comments
        ? {status: this.comments}
        : await this.failure();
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

  private async dialog(): Promise<{
    chatChanged: boolean;
    comments: EditResult;
    saved: boolean;
  }> {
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
    if (!chatChanged && !comments.changed) {
      return {chatChanged, comments, saved: true};
    }
    this.report('save', 'studioChat', 'studioComments');
    await this.wait('save');
    // NOTE(0913vision): Studio can close the dialog before the write reaches YouTube.
    return {chatChanged, comments, saved: await this.dialogToast()};
  }

  private async applyDialog(): Promise<{
    chat: StudioSettingsResult['chat'];
    comments: StudioSettingsResult['comments'];
    replayFailure?: StudioSettingsResult['replay'];
  }> {
    try {
      const dialog = await this.dialog();
      if (!dialog.saved) await this.reload('studioChat', 'studioComments');
      else {
        if (!dialog.comments.changed) {
          this.settle(
            'studioComments',
            dialog.comments.failure ?? {status: this.comments},
          );
        }
        if (!dialog.chatChanged) this.settle('studioChat', {status: 'off'});
      }
      this.readingBack = true;
      if (dialog.chatChanged || dialog.comments.changed) {
        this.report('verify', 'studioChat', 'studioComments');
        await this.wait('open');
        await this.wait('dialog');
      }
      const chat =
        this.outcomes.studioChat ??
        ((await this.readChat()) === 'off'
          ? {status: 'off'}
          : await this.failure());
      this.settle('studioChat', chat);
      const comments =
        this.outcomes.studioComments ?? (await this.verifyComments());
      this.settle('studioComments', comments);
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
