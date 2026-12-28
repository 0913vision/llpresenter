import type {LlpApi} from '@contracts/ipc/api';
import type {Timer} from '@core/schema/tools/timers';
import {useLive} from '@renderer/session/live';
import {
  fillTimerTokens,
  hasTickingToken,
} from '@renderer/rendering/timerTokens';
import {useTimerNow} from '../timers/useTimerNow';

export function PropText({
  api,
  text,
  timers,
}: {
  readonly api: LlpApi;
  readonly text: string;
  readonly timers: readonly Timer[];
}) {
  const runs = useLive(view => view.state?.timers);
  const source = {list: timers, runs};
  const now = useTimerNow(api, hasTickingToken(text, source));
  return fillTimerTokens(text, source, now);
}
