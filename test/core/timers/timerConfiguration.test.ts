import {expect, it} from 'vitest';
import {MAX_TIMER_SECONDS} from '@core/schema/tools/timers';
import {
  timerDateReason,
  timerTimeReason,
  validTimerConfiguration,
} from '@core/timers/timerConfiguration';

it('checks real calendar dates and strict 24-hour times with the persisted schemas', () => {
  for (const date of ['2028-02-29', '2026-10-28']) {
    expect(timerDateReason(date)).toBeUndefined();
  }
  for (const date of ['', '2027-02-29', '2026-04-31', '2026-1-01']) {
    expect(timerDateReason(date)).toBeDefined();
  }
  for (const time of ['00:00', '23:59']) {
    expect(timerTimeReason(time)).toBeUndefined();
  }
  for (const time of ['', '24:00', '12:60', '1:00']) {
    expect(timerTimeReason(time)).toBeDefined();
  }
  expect(timerDateReason(undefined)).toBeUndefined();
  expect(
    validTimerConfiguration({
      kind: 'countdownTo',
      time: '00:00',
      overrun: true,
    }),
  ).toBe(true);
});

it('bounds elapsed starts and refuses a countdown to a date that does not exist', () => {
  for (const start of [-1, 0.5, NaN, Infinity, MAX_TIMER_SECONDS + 1]) {
    expect(validTimerConfiguration({kind: 'elapsed', start})).toBe(false);
  }
  expect(
    validTimerConfiguration({kind: 'elapsed', start: MAX_TIMER_SECONDS}),
  ).toBe(true);
  expect(
    validTimerConfiguration({
      kind: 'countdownTo',
      date: '2027-02-29',
      time: '12:00',
      overrun: true,
    }),
  ).toBe(false);
});
