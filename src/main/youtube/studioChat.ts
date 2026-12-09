import {setTimeout as delay} from 'node:timers/promises';
import type {StudioAction} from './studioPage';
import type {StudioPageResult} from '@core/schema/youtube/studioProtocol';
import type {StudioChatStep} from '@core/schema/youtube/youtubeIpc';

/** Studio's live control room shows its Edit button about 6 s after loading. */
export const STUDIO_STEP_TIMEOUT_MS = 20_000;
const CHECK_INTERVAL_MS = 200;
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

export type StudioSettingResult<Verified extends 'on' | 'off'> =
  | {readonly status: Verified}
  | {readonly status: 'signed-out'}
  | {
      readonly status: 'failed';
      readonly step: StudioChatStep;
      readonly detail?: string | undefined;
    };

export interface StudioSettingsResult {
  readonly chat: StudioSettingResult<'off'>;
  readonly comments: StudioSettingResult<'on' | 'off'>;
  readonly replay: StudioSettingResult<'on' | 'off'>;
}

export interface StudioSettings {
  readonly comments: boolean;
  readonly unlistReplay: boolean;
}

class StudioSignedOut extends Error {}

async function waitForPage(
  page: StudioPage,
  action: StudioAction,
  {
    signal,
    previousDocument,
  }: {
    readonly signal: AbortSignal;
    readonly previousDocument?: number | undefined;
  },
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

/** Reads what the page shows after a failed step; never throws. */
async function describePage(
  page: StudioPage,
  signal: AbortSignal,
  action: 'describe' | 'describeReplay' = 'describe',
): Promise<string | undefined> {
  try {
    const deadline = AbortSignal.any([
      signal,
      AbortSignal.timeout(DESCRIBE_TIMEOUT_MS),
    ]);
    return (await page.act(action, deadline)).detail;
  } catch {
    return undefined;
  }
}

async function applyReplay(
  page: StudioPage,
  unlistReplay: boolean,
  {signal, timeout}: {readonly signal: AbortSignal; readonly timeout: number},
): Promise<StudioSettingsResult['replay']> {
  const desired = unlistReplay ? 'on' : 'off';
  let step: StudioChatStep = 'replay';
  function deadline(): AbortSignal {
    return AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
  }
  function wait(action: StudioAction, previousDocument?: number) {
    return waitForPage(page, action, {signal: deadline(), previousDocument});
  }
  try {
    const before = await wait('readReplay');
    const changed = before.state !== desired;
    if (changed) {
      await wait(unlistReplay ? 'enableReplay' : 'disableReplay');
      step = 'save';
      await wait('saveReplay');
      await wait('saved').catch((error: unknown) => {
        if (error instanceof StudioSignedOut || signal.aborted) throw error;
      });
      step = 'reload';
      await page.reload(deadline());
      await wait('ready', before.document);
    }
    step = 'verify';
    const after = await wait(
      'readReplay',
      changed ? before.document : undefined,
    );
    if (after.state === desired) return {status: desired};
  } catch (error) {
    if (error instanceof StudioSignedOut) return {status: 'signed-out'};
  }
  return {
    status: 'failed',
    step,
    detail: await describePage(page, signal, 'describeReplay'),
  };
}

/** Applies the replay setting in the control room and chat and comments in its edit dialog. */
export async function applyStudioSettings(
  page: StudioPage,
  signal: AbortSignal,
  {
    comments,
    unlistReplay,
    timeout = STUDIO_STEP_TIMEOUT_MS,
  }: StudioSettings & {
    readonly timeout?: number;
  },
): Promise<StudioSettingsResult> {
  const desiredComments = comments ? 'on' : 'off';
  let step: StudioChatStep = 'load';
  let replay: StudioSettingsResult['replay'] | undefined;
  function deadline(): AbortSignal {
    return AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
  }
  function wait(action: StudioAction, previousDocument?: number) {
    return waitForPage(page, action, {signal: deadline(), previousDocument});
  }
  async function failed() {
    return {
      status: 'failed',
      step,
      detail: await describePage(page, signal),
    } as const;
  }
  async function editComments() {
    try {
      step = 'details';
      await wait('details');
      step = 'comments';
      const before = await wait('readComments');
      if (before.state === desiredComments) {
        await wait('closeComments');
        return {changed: false};
      }
      if (
        before.state !== 'on' &&
        before.state !== 'off' &&
        before.state !== 'paused'
      ) {
        return {changed: false, failure: await failed()};
      }
      await wait(comments ? 'enableComments' : 'disableComments');
      return {changed: true};
    } catch (error) {
      if (error instanceof StudioSignedOut || signal.aborted) throw error;
      return {changed: false, failure: await failed()};
    }
  }
  try {
    await page.navigate(deadline());
    await wait('ready');
    replay = await applyReplay(page, unlistReplay, {signal, timeout});
    if (replay.status === 'signed-out') throw new StudioSignedOut();
    step = 'edit';
    await wait('open');
    const commentsEdit = await editComments();
    step = 'customize';
    await wait('customize');
    step = 'chat';
    const before = await wait('read');
    if (before.state !== 'on' && before.state !== 'off') {
      throw new Error('Unknown Studio chat state');
    }
    if (before.state === 'on') {
      await wait('disable');
    }
    if (commentsEdit.changed || before.state === 'on') {
      step = 'save';
      await wait('save');
      // NOTE(0913vision): the dialog closes before the save reaches YouTube and a reload then drops it; the saved toast
      // marks the end. Without the toast the step still ends at its timeout, and the read-back below decides.
      await wait('saved').catch((error: unknown) => {
        if (error instanceof StudioSignedOut || signal.aborted) throw error;
      });
    }
    step = 'reload';
    await page.reload(deadline());
    await wait('ready', before.document);
    step = 'verify';
    await wait('open', before.document);
    await wait('customize', before.document);
    const after = await wait('read', before.document);
    const chat =
      after.state === 'off' ? ({status: 'off'} as const) : await failed();
    if (commentsEdit.failure) {
      return {chat, comments: commentsEdit.failure, replay};
    }
    try {
      step = 'details';
      await wait('details', before.document);
      step = 'comments';
      const afterComments = await wait('readComments', before.document);
      await wait('closeComments', before.document);
      return {
        chat,
        replay,
        comments:
          afterComments.state === desiredComments
            ? {status: desiredComments}
            : await failed(),
      };
    } catch (error) {
      if (error instanceof StudioSignedOut) throw error;
      return {chat, comments: await failed(), replay};
    }
  } catch (error) {
    const outcome =
      error instanceof StudioSignedOut
        ? ({status: 'signed-out'} as const)
        : await failed();
    return {
      chat: outcome,
      comments: outcome,
      replay:
        replay ??
        (outcome.status === 'failed' ? {status: 'failed', step} : outcome),
    };
  }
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
