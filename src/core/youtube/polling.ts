import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';

const FAST_INTERVAL = 5000;
const REGULAR_INTERVAL = 15_000;
const IDLE_INTERVAL = 5 * 60 * 1000;
const MAX_BACKOFF_EXPONENT = Math.ceil(
  Math.log2(IDLE_INTERVAL / FAST_INTERVAL),
);
const HOUR = 60 * 60 * 1000;
const PREFLIGHT_WINDOW = 3 * HOUR;
const pacificHour = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  hour: '2-digit',
  hourCycle: 'h23',
});

interface PollingState {
  readonly lifecycle: YoutubeState['lifecycle'];
  readonly health: YoutubeState['health'];
  readonly transitionPending: boolean;
  readonly waitingForReady: boolean;
  readonly now: number;
  readonly scheduledStartAt: number | undefined;
  readonly tabVisibleSince: number | undefined;
}

/** Chooses the polling interval and whether to read health at that cadence. */
export function youtubePolling({
  lifecycle,
  health,
  transitionPending,
  waitingForReady,
  now,
  scheduledStartAt,
  tabVisibleSince,
}: PollingState) {
  const starting = lifecycle === 'testStarting' || lifecycle === 'liveStarting';
  const readHealth =
    lifecycle !== 'complete' &&
    (starting ||
      lifecycle === 'testing' ||
      lifecycle === 'live' ||
      health !== 'noData' ||
      waitingForReady);
  if (transitionPending || starting || (waitingForReady && readHealth)) {
    return {interval: FAST_INTERVAL, readHealth};
  }
  if (readHealth) return {interval: REGULAR_INTERVAL, readHealth};
  if (
    tabVisibleSince === undefined ||
    (lifecycle !== 'created' && lifecycle !== 'ready')
  ) {
    return {interval: IDLE_INTERVAL, readHealth: false};
  }
  const untilWindow =
    scheduledStartAt === undefined
      ? 0
      : scheduledStartAt - PREFLIGHT_WINDOW - now;
  if (untilWindow > 0) {
    return {interval: Math.min(IDLE_INTERVAL, untilWindow), readHealth: false};
  }
  return now <= (scheduledStartAt ?? tabVisibleSince) + PREFLIGHT_WINDOW
    ? {interval: REGULAR_INTERVAL, readHealth: true}
    : {interval: IDLE_INTERVAL, readHealth: false};
}

/** Computes the next delay after a failed poll, up to five minutes. */
export function youtubePollBackoff(failures: number): number {
  return Math.min(
    IDLE_INTERVAL,
    FAST_INTERVAL * 2 ** Math.min(failures - 1, MAX_BACKOFF_EXPONENT),
  );
}

/** Returns the next midnight in Pacific time, including daylight saving changes. */
export function youtubeQuotaReset(now: number): number {
  // NOTE(0913vision): Pacific midnight always falls on a whole UTC hour.
  let reset = (Math.floor(now / HOUR) + 1) * HOUR;
  while (pacificHour.format(reset) !== '00') reset += HOUR;
  return reset;
}
