import {
  timerDateReason,
  timerTimeReason,
  type TimerConfiguration,
} from '@core/timers';
import {parseTimerDuration} from './TimerDurationFields';

const SECONDS_PER_MINUTE = 60;

/** Types offered by the compact timer's context menu. */
export const TIMER_DRAFT_KINDS = [
  {value: 'countdown', label: '카운트다운'},
  {value: 'countdownTo', label: '시각까지'},
  {value: 'elapsed', label: '경과'},
] as const;

export type TimerDraftKind = (typeof TIMER_DRAFT_KINDS)[number]['value'];

/** Formats a duration for the drafts' single minutes-and-seconds field. */
export function draftDurationText(seconds: number): string {
  return [
    Math.floor(seconds / SECONDS_PER_MINUTE),
    seconds % SECONDS_PER_MINUTE,
  ]
    .map(part => String(part).padStart(2, '0'))
    .join(':');
}

/** Converts the compact time field into the selected timer configuration. */
export function draftTimerConfiguration(
  kind: TimerConfiguration['kind'],
  text: string,
  overrun: boolean,
): {
  readonly configuration?: TimerConfiguration;
  readonly reason?: string;
} {
  if (kind === 'clock') return {configuration: {kind}};
  if (kind === 'countdownTo') {
    const [date = '', time = '', extra] = text.trim().split(/\s+/u);
    const reason =
      extra === undefined
        ? (timerDateReason(date) ?? timerTimeReason(time))
        : '날짜와 시각을 연-월-일 시:분 형식으로 입력하십시오.';
    return reason ? {reason} : {configuration: {kind, date, time, overrun}};
  }
  const [minutes = '', seconds = '', extra] = text.trim().split(':');
  if (extra !== undefined || !/^\d{2}$/u.test(seconds)) {
    return {reason: '시간을 분:초 형식으로 입력하십시오.'};
  }
  const result = parseTimerDuration(
    minutes,
    seconds,
    kind === 'elapsed' ? 0 : 1,
  );
  const duration = result.duration;
  if (duration === undefined) {
    return {
      reason:
        result.minutesReason ?? result.secondsReason ?? '시간을 확인하십시오.',
    };
  }
  return {
    configuration:
      kind === 'elapsed' ? {kind, start: duration} : {kind, duration, overrun},
  };
}
