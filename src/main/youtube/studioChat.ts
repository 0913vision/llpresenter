import {setTimeout as delay} from 'node:timers/promises';
import type {StudioAction} from './studioPage';
import type {StudioPageResult} from '@core/schema/youtube/studioProtocol';
import type {StudioChatStep} from '@core/schema/youtube/youtubeIpc';

export const STUDIO_STEP_TIMEOUT_MS = 20_000;
const CHECK_INTERVAL_MS = 100;
const DESCRIBE_TIMEOUT_MS = 3000;

export interface StudioPage {
  navigate(signal: AbortSignal): Promise<void>;
  reload(signal: AbortSignal): Promise<void>;
  act(
    action: StudioAction,
    signal: AbortSignal,
    previousDocument?: number,
  ): Promise<StudioPageResult>;
}

export type StudioSettingResult<Verified extends 'on' | 'off' | 'paused'> =
  | {readonly status: Verified}
  | {readonly status: 'signed-out'}
  | {
      readonly status: 'failed';
      readonly step: StudioChatStep;
      readonly detail?: string | undefined;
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

interface StudioRun {
  readonly timeout?: number;
  readonly progress?: StudioProgress | undefined;
  readonly timing?: ((step: string, elapsed: number) => void) | undefined;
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

interface ReplayEdit extends EditResult {
  readonly saveConfirmed?: boolean;
}

class StudioSignedOut extends Error {}

async function waitForPage(
  page: StudioPage,
  action: StudioAction,
  {
    signal,
    previousDocument,
  }: {signal: AbortSignal; previousDocument?: number | undefined},
): Promise<StudioPageResult> {
  for (;;) {
    signal.throwIfAborted();
    const reply = await page.act(action, signal, previousDocument);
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
  private readonly timeout: number;
  private readonly comments: SwitchValue;
  private readonly replay: SwitchValue;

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

  private async time<T>(name: string, work: () => Promise<T>): Promise<T> {
    const start = performance.now();
    try {
      return await work();
    } finally {
      this.run.timing?.(name, performance.now() - start);
    }
  }

  private wait(action: StudioAction) {
    return this.time(this.readingBack ? `readBack.${action}` : action, () =>
      waitForPage(this.page, action, {
        signal: this.deadline(),
        previousDocument: this.previousDocument,
      }),
    );
  }

  private report(step: StudioChatStep, ...settings: StudioSetting[]): void {
    this.step = step;
    for (const setting of settings) this.run.progress?.(setting, step);
  }

  private async failure(
    describe: 'describe' | 'describeReplay' = 'describe',
  ): Promise<StudioFailure> {
    try {
      const {detail} = await this.page.act(
        describe,
        this.deadline(DESCRIBE_TIMEOUT_MS),
      );
      return {status: 'failed', step: this.step, detail};
    } catch {
      this.signal.throwIfAborted();
      return {status: 'failed', step: this.step, detail: undefined};
    }
  }

  private async toast(name: 'dialogToast' | 'replayToast'): Promise<boolean> {
    return this.time(name, async () => {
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

  private async editReplay(): Promise<ReplayEdit> {
    this.report('replay', 'studioReplay');
    try {
      const {state} = await this.wait('readReplay');
      if (state === this.replay) return {changed: false};
      if (state !== 'on' && state !== 'off') {
        return {changed: false, failure: await this.failure('describeReplay')};
      }
      await this.wait(this.replay === 'on' ? 'enableReplay' : 'disableReplay');
      this.report('save', 'studioReplay');
      const saved = await this.wait('saveReplay');
      return {
        changed: true,
        saveConfirmed:
          saved.state === 'done' && (await this.toast('replayToast')),
      };
    } catch (error) {
      if (error instanceof StudioSignedOut) throw error;
      return {changed: false, failure: await this.failure('describeReplay')};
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
    let replay: StudioSettingsResult['replay'] | undefined;
    try {
      await this.openRoom();
      this.report('replay', 'studioReplay');
      replay = await this.readSetting(
        async () => (await this.wait('readReplay')).state,
        isSwitchValue,
        'describeReplay',
      );
      this.report('edit', 'studioChat', 'studioComments');
      await this.wait('open');
      await this.wait('dialog');
      const comments = await this.readSetting(
        async () => {
          const status = await this.readComments();
          await this.wait('closeComments');
          return status;
        },
        value => isSwitchValue(value) || value === 'paused',
      );
      const chat = await this.readSetting(() => this.readChat(), isSwitchValue);
      return {chat, comments, replay};
    } catch (error) {
      const outcome = await this.readFailure(error);
      return {chat: outcome, comments: outcome, replay: replay ?? outcome};
    }
  }

  private async openRoom() {
    this.report('load', 'studioChat', 'studioComments', 'studioReplay');
    await this.time('navigate', () => this.page.navigate(this.deadline()));
    return this.wait('ready');
  }

  private async readFailure(error: unknown) {
    return error instanceof StudioSignedOut
      ? ({status: 'signed-out'} as const)
      : this.failure();
  }

  private async verifyComments(
    edit: EditResult,
  ): Promise<StudioSettingsResult['comments']> {
    if (edit.failure) return edit.failure;
    if (!edit.changed) return {status: this.comments};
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

  private async verifyReplay(
    edit: EditResult,
  ): Promise<StudioSettingsResult['replay']> {
    if (edit.failure) return edit.failure;
    if (!edit.changed) return {status: this.replay};
    this.report('verify', 'studioReplay');
    try {
      const {state} = await this.wait('readReplay');
      if (state === this.replay) return {status: this.replay};
    } catch (error) {
      if (error instanceof StudioSignedOut) throw error;
    }
    return this.failure('describeReplay');
  }

  private async verifyReplayInPlace(document: number): Promise<boolean> {
    this.report('verify', 'studioReplay');
    try {
      const reply = await this.time('readBack.verifyReplay', () =>
        this.page.act('verifyReplay', this.deadline()),
      );
      if (reply.state === 'signed-out') throw new StudioSignedOut();
      return reply.document === document && reply.state === this.replay;
    } catch (error) {
      if (error instanceof StudioSignedOut) throw error;
      this.signal.throwIfAborted();
      return false;
    }
  }

  private async reload(document: number): Promise<void> {
    this.report('reload', 'studioChat', 'studioComments', 'studioReplay');
    this.readingBack = true;
    this.previousDocument = document;
    await this.time('reload', () => this.page.reload(this.deadline()));
    await this.wait('ready');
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
    return {chatChanged, comments, saved: await this.toast('dialogToast')};
  }

  async apply(): Promise<StudioSettingsResult> {
    let replay: StudioSettingsResult['replay'] | undefined;
    try {
      const {document} = await this.openRoom();
      const replayEdit = await this.editReplay();
      if (!replayEdit.changed) replay = await this.verifyReplay(replayEdit);
      const dialog = await this.dialog().catch(async (error: unknown) => {
        if (error instanceof StudioSignedOut) throw error;
        return {failure: await this.failure()};
      });

      // NOTE(0913vision): The replay switch can update optimistically. An
      // explicit save acknowledgment is needed to trust the in-place value.
      const dialogNeedsReload = 'saved' in dialog && !dialog.saved;
      if (
        !dialogNeedsReload &&
        replayEdit.saveConfirmed &&
        (await this.verifyReplayInPlace(document))
      ) {
        replay = {status: this.replay};
      }
      if (dialogNeedsReload || (replayEdit.changed && !replay)) {
        await this.reload(document);
      }
      this.readingBack = true;
      replay ??= await this.verifyReplay(replayEdit);
      if ('failure' in dialog) {
        return {chat: dialog.failure, comments: dialog.failure, replay};
      }
      if (dialog.chatChanged || dialog.comments.changed) {
        this.report('verify', 'studioChat', 'studioComments');
        await this.wait('open');
        await this.wait('dialog');
      }
      const chat =
        !dialog.chatChanged || (await this.readChat()) === 'off'
          ? ({status: 'off'} as const)
          : await this.failure();
      return {
        chat,
        comments: await this.verifyComments(dialog.comments),
        replay,
      };
    } catch (error) {
      const outcome = await this.readFailure(error);
      return {chat: outcome, comments: outcome, replay: replay ?? outcome};
    }
  }
}

function isSwitchValue(value: string): value is SwitchValue {
  return value === 'on' || value === 'off';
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
