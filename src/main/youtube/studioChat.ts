import {setTimeout as delay} from 'node:timers/promises';
import type {StudioAction} from './studioPage';
import type {StudioPageResult} from '@core/schema/youtube/studioProtocol';
import type {StudioChatStep} from '@core/schema/youtube/youtubeIpc';

export const STUDIO_STEP_TIMEOUT_MS = 10_000;
const CHECK_INTERVAL_MS = 200;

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
  | {readonly status: 'failed'; readonly step: StudioChatStep};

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
      await wait('saved');
    } else if (before.state !== 'off') {
      return {status: 'failed', step};
    }
    step = 'reload';
    await page.reload(deadline());
    await wait('ready', before.document);
    step = 'verify';
    await wait('open', before.document);
    await wait('customize', before.document);
    const after = await wait('read', before.document);
    return after.state === 'off' ? {status: 'off'} : {status: 'failed', step};
  } catch (error) {
    return error instanceof StudioSignedOut
      ? {status: 'signed-out'}
      : {status: 'failed', step};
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
