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

export type StudioChatResult =
  | {readonly status: 'off' | 'signed-out'}
  | {
      readonly status: 'failed';
      readonly step: StudioChatStep;
      /** What the page showed when the step failed, for the log only. */
      readonly detail?: string | undefined;
    };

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
): Promise<string | undefined> {
  try {
    const deadline = AbortSignal.any([
      signal,
      AbortSignal.timeout(DESCRIBE_TIMEOUT_MS),
    ]);
    return (await page.act('describe', deadline)).detail;
  } catch {
    return undefined;
  }
}

/** Runs the edit and requires an unchecked control in a fresh document. */
export async function disableStudioChat(
  page: StudioPage,
  signal: AbortSignal,
  timeout = STUDIO_STEP_TIMEOUT_MS,
): Promise<StudioChatResult> {
  let step: StudioChatStep = 'load';
  function deadline(): AbortSignal {
    return AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
  }
  function wait(action: StudioAction, previousDocument?: number) {
    return waitForPage(page, action, {signal: deadline(), previousDocument});
  }
  async function failed(): Promise<StudioChatResult> {
    return {status: 'failed', step, detail: await describePage(page, signal)};
  }
  try {
    await page.navigate(deadline());
    await wait('ready');
    step = 'edit';
    await wait('open');
    step = 'customize';
    await wait('customize');
    step = 'chat';
    const before = await wait('read');
    if (before.state === 'on') {
      await wait('disable');
      step = 'save';
      await wait('save');
      // NOTE(0913vision): the dialog closes before the save reaches YouTube and a reload then drops it; the saved toast
      // marks the end. Without the toast the step still ends at its timeout, and the read-back below decides.
      await wait('saved').catch((error: unknown) => {
        if (error instanceof StudioSignedOut || signal.aborted) throw error;
      });
    } else if (before.state !== 'off') {
      return await failed();
    }
    step = 'reload';
    await page.reload(deadline());
    await wait('ready', before.document);
    step = 'verify';
    await wait('open', before.document);
    await wait('customize', before.document);
    const after = await wait('read', before.document);
    return after.state === 'off' ? {status: 'off'} : await failed();
  } catch (error) {
    return error instanceof StudioSignedOut
      ? {status: 'signed-out'}
      : await failed();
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
