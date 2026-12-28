import type {LlpApi} from '@contracts/ipc/api';
import {logFailure} from './logFailure';
/**
 * Runs one step of a flow. A rejected call is logged with `what` and answers
 * `undefined`, so each step can tell its own failure apart.
 */
export async function settle<T>(
  api: Pick<LlpApi, 'log'> | undefined,
  what: string,
  run: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await run();
  } catch (cause) {
    logFailure(api, what, cause);
    return undefined;
  }
}
