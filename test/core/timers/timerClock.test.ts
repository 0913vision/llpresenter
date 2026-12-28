import {describe, expect, it} from 'vitest';
import {type Timer, parseTimers} from '@core/schema/tools/timers';
import type {TimerRun} from '@core/schema/tools/timerState';
import {
  countedMs,
  isTimerTicking,
  localDay,
  timerText,
  type TimerNow,
} from '@core/timers/timerClock';

const WALL = new Date(2026, 9, 26, 10, 0, 0).getTime();
const TODAY = localDay(WALL);
const TIMER = 5_000_000;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

function timer(fields: object): Timer {
  const parsed = parseTimers(
    JSON.stringify({
      format: 'llsettings.timers',
      schemaVersion: 1,
      timers: [
        {
          id: '00000000-0000-4000-8000-000000000090',
          name: 'Fixture',
          ...fields,
        },
      ],
    }),
    'timers.json',
  );
  const first = parsed.ok ? parsed.value.data.timers[0] : undefined;
  if (first === undefined) throw new Error('Invalid timer fixture');
  return first;
}

function after(ms: number): TimerNow {
  return {timer: TIMER + ms, wall: WALL + ms};
}

function running(counted = 0, day = TODAY): TimerRun {
  return {
    state: 'running',
    since: TIMER,
    countedMs: counted,
    day,
  };
}
function paused(
  wallAt: number,
  counted: number,
  day = TODAY,
): Extract<TimerRun, {state: 'paused'}> {
  return {
    state: 'paused',
    at: TIMER,
    countedMs: counted,
    day,
    wallAt,
  };
}

describe('countedMs', () => {
  it('adds the running time to what was counted before', () => {
    expect(countedMs(undefined, TIMER)).toBe(0);
    expect(countedMs(running(2 * SECOND), TIMER + 5 * SECOND)).toBe(7 * SECOND);
    expect(countedMs(paused(WALL, 3 * SECOND), TIMER + HOUR)).toBe(3 * SECOND);
  });

  it('adds nothing for a reading before the start', () => {
    expect(countedMs(running(4 * SECOND), TIMER - MINUTE)).toBe(4 * SECOND);
  });
});

describe('timerText', () => {
  const thirtyFive = timer({kind: 'countdown', duration: 35 * 60});
  const minute = timer({kind: 'countdown', duration: 60});

  it('shows a countdown from its full duration and counts down while running', () => {
    expect(timerText(thirtyFive, undefined, after(0))).toBe('35:00');
    expect(timerText(thirtyFive, running(), after(90 * SECOND))).toBe('33:30');
    expect(timerText(thirtyFive, running(), after(90 * SECOND - 400))).toBe(
      '33:31',
    );
    expect(timerText(thirtyFive, paused(WALL, MINUTE), after(HOUR))).toBe(
      '34:00',
    );
  });

  it('never moves a running countdown back when the wall clock steps back', () => {
    const atThirty = timerText(minute, running(), after(30 * SECOND));
    const steppedBack = timerText(minute, running(), {
      timer: TIMER + 30 * SECOND,
      wall: WALL + 20 * SECOND,
    });
    expect([atThirty, steppedBack]).toEqual(['0:30', '0:30']);
  });

  it('follows the wall clock for a time of day, corrections included', () => {
    const service = timer({kind: 'countdownTo', time: '11:00'});
    const halfPast = WALL + 30 * MINUTE;
    const read = (subject: Timer, wall: number) =>
      timerText(subject, running(), {timer: TIMER + 30 * MINUTE, wall});
    expect(read(service, halfPast)).toBe('30:00');
    expect(read(service, halfPast - 10 * SECOND)).toBe('30:10');
  });

  it('keeps counting a countdown past 0 with a leading minus', () => {
    const counted = 35 * MINUTE;
    expect(timerText(thirtyFive, running(counted), after(500))).toBe('0:00');
    expect(timerText(thirtyFive, running(counted), after(61 * SECOND))).toBe(
      '-1:01',
    );
  });

  it.each([
    {kind: 'countdown', duration: 60},
    {kind: 'countdownTo', date: '2026-10-26', time: '10:01'},
  ])(
    'clamps a stop-at-zero countdown and keeps a completed one at zero: %j',
    fields => {
      const stopping = timer({...fields, overrun: false});
      const continuing = timer({...fields, overrun: true});
      expect(timerText(stopping, running(), after(30 * SECOND))).toBe('0:30');
      expect(timerText(stopping, running(), after(61 * SECOND))).toBe('0:00');
      expect(timerText(continuing, running(), after(61 * SECOND))).toBe(
        '-0:01',
      );
      const completed: TimerRun = {
        ...paused(WALL + MINUTE, MINUTE),
        completed: true,
      };
      expect(
        timerText(stopping, completed, {timer: TIMER, wall: WALL - HOUR}),
      ).toBe('0:00');
    },
  );

  it('shows hours from an hour on', () => {
    const long = timer({kind: 'countdown', duration: 2 * 3600 + 5});
    expect(timerText(long, undefined, after(0))).toBe('2:00:05');
  });

  it('counts down to a time of day, and past it with a leading minus', () => {
    const service = timer({kind: 'countdownTo', time: '10:30'});
    expect(timerText(service, undefined, after(0))).toBe('30:00');
    expect(timerText(service, running(), after(31 * MINUTE))).toBe('-1:00');
    expect(timerText(service, paused(WALL + 10 * MINUTE, 0), after(HOUR))).toBe(
      '20:00',
    );
  });

  it.each([
    ['22:00', 0, '12:00:00'],
    ['22:00', -HOUR, '13:00:00'],
    ['10:30', 35 * MINUTE, '-5:00'],
    ['00:00', 2 * HOUR, '-12:00:00'],
    ['00:00', 2 * HOUR + SECOND, '11:59:59'],
    ['00:00', 12 * HOUR + 49 * MINUTE + 12 * SECOND, '1:10:48'],
  ] as const)('reads %s at offset %i as %s', (time, offset, expected) => {
    expect(
      timerText(timer({kind: 'countdownTo', time}), undefined, after(offset)),
    ).toBe(expected);
  });

  it.each([
    ['2026-10-27', '25:00:00'],
    ['2026-10-26', '1:00:00'],
    ['2026-10-19', '1:00:00'],
  ])('resolves a dated target on %s', (date, expected) => {
    const target = timer({kind: 'countdownTo', date, time: '11:00'});
    expect(timerText(target, undefined, after(0))).toBe(expected);
  });

  it('keeps a dated target through twelve hours of overrun', () => {
    const target = timer({
      kind: 'countdownTo',
      date: '2026-10-25',
      time: '22:00',
    });
    expect(timerText(target, undefined, after(0))).toBe('-12:00:00');
    expect(timerText(target, undefined, after(SECOND))).toBe('11:59:59');
  });

  it.each([
    {
      timeZone: 'Asia/Seoul',
      wall: Date.UTC(2026, 11, 31, 14, 50),
      time: '00:00',
      expected: '10:00',
    },
    {
      timeZone: 'Asia/Seoul',
      wall: Date.UTC(2026, 3, 30, 14, 50),
      time: '00:00',
      expected: '10:00',
    },
    {
      timeZone: 'America/New_York',
      wall: Date.UTC(2026, 2, 8, 4, 50),
      time: '03:30',
      expected: '2:40:00',
    },
    {
      timeZone: 'America/New_York',
      wall: Date.UTC(2026, 10, 1, 3, 50),
      time: '03:30',
      expected: '4:40:00',
    },
  ])(
    'uses calendar days in $timeZone at $wall',
    ({timeZone, wall, time, expected}) => {
      expect(
        timerText(timer({kind: 'countdownTo', time}), undefined, {
          timer: TIMER,
          wall,
          timeZone,
        }),
      ).toBe(expected);
    },
  );

  it('keeps the day a run started when it runs past midnight', () => {
    const lastMinute = timer({kind: 'countdownTo', time: '23:59'});
    const beforeMidnight = new Date(2026, 9, 26, 23, 59, 59).getTime();
    const afterMidnight = new Date(2026, 9, 27, 0, 0, 30).getTime();
    const read = (subject: Timer, wall: number) =>
      timerText(subject, running(), {timer: TIMER, wall});
    expect(read(lastMinute, beforeMidnight)).toBe('-0:59');
    expect(read(lastMinute, afterMidnight)).toBe('-1:30');
    expect(
      timerText(lastMinute, paused(beforeMidnight, 0), {
        timer: TIMER,
        wall: afterMidnight,
      }),
    ).toBe('-0:59');
  });

  it('uses the main process timezone for clocks and wall-time targets', () => {
    const now = {
      timer: TIMER,
      wall: Date.UTC(2026, 0, 1, 0, 0),
      timeZone: 'Asia/Seoul',
    };
    expect(timerText(timer({kind: 'clock'}), undefined, now)).toBe('09:00:00');
    expect(
      timerText(timer({kind: 'countdownTo', time: '09:30'}), undefined, now),
    ).toBe('30:00');
    expect(localDay(now.wall, now.timeZone)).toBe(Date.UTC(2025, 11, 31, 15));
  });

  it('shows a clock as 24-hour HH:mm:ss', () => {
    const clock = timer({kind: 'clock'});
    expect(timerText(clock, undefined, after(13 * HOUR + 5 * SECOND))).toBe(
      '23:00:05',
    );
  });

  it('counts down to the configured date across midnight, with the target day held', () => {
    const target = timer({
      kind: 'countdownTo',
      date: '2026-10-28',
      time: '00:01',
    });
    const wall = new Date(2026, 9, 27, 23, 59, 30).getTime();
    const day = localDay(wall + MINUTE);
    expect(timerText(target, undefined, {timer: TIMER, wall})).toBe('1:30');
    expect(timerText(target, running(0, day), {timer: TIMER, wall})).toBe(
      '1:30',
    );
    expect(
      timerText(target, running(0, day), {
        timer: TIMER,
        wall: wall + 2 * MINUTE,
      }),
    ).toBe('-0:30');
    expect(timerText(target, paused(wall, 0, day), after(72 * HOUR))).toBe(
      '1:30',
    );
    expect(
      timerText(target, running(0, day), {timer: TIMER, wall: wall - SECOND}),
    ).toBe('1:31');
  });

  it('uses the explicit calendar year even for dates before 100 AD', () => {
    const target = timer({
      kind: 'countdownTo',
      date: '0099-01-02',
      time: '00:01',
    });
    const wall = new Date(WALL);
    wall.setFullYear(99, 0, 2);
    wall.setHours(0, 0, 0, 0);
    expect(
      timerText(target, undefined, {timer: TIMER, wall: wall.getTime()}),
    ).toBe('1:00');
  });

  it('counts elapsed duration from its start value on the monotonic clock', () => {
    const elapsed = timer({kind: 'elapsed', start: 3599.5});
    expect(timerText(elapsed, undefined, after(0))).toBe('59:59');
    expect(timerText(elapsed, running(), after(500))).toBe('1:00:00');
    expect(
      timerText(elapsed, running(SECOND), {
        timer: TIMER + 500,
        wall: WALL - HOUR,
      }),
    ).toBe('1:00:01');
    expect(timerText(elapsed, paused(WALL, 2 * SECOND), after(HOUR))).toBe(
      '1:00:01',
    );
    expect(
      timerText(timer({kind: 'elapsed', start: 0}), undefined, after(HOUR)),
    ).toBe('0:00');
  });
});

describe('isTimerTicking', () => {
  it('ticks for an idle wall-clock target until paused or completed', () => {
    const target = timer({kind: 'countdownTo', time: '11:00'});
    expect(isTimerTicking(target, undefined)).toBe(true);
    expect(isTimerTicking(target, running())).toBe(true);
    expect(isTimerTicking(target, paused(WALL, 0))).toBe(false);
    expect(isTimerTicking(target, {...paused(WALL, 0), completed: true})).toBe(
      false,
    );
  });

  it('ticks for running durations and clocks', () => {
    const countdown = timer({kind: 'countdown', duration: 60});
    expect(isTimerTicking(countdown, undefined)).toBe(false);
    expect(isTimerTicking(countdown, running())).toBe(true);
    expect(isTimerTicking(countdown, paused(WALL, 0))).toBe(false);
    expect(isTimerTicking(timer({kind: 'clock'}), undefined)).toBe(true);
  });
});

describe('a run that holds its definition', () => {
  const held = timer({kind: 'countdown', duration: 600});
  const edited = timer({kind: 'elapsed', start: 5});

  it('shows the held definition, whatever the saved one became', () => {
    const run = {...running(0), timer: held};
    expect(timerText(edited, run, after(MINUTE))).toBe('9:00');
    expect(
      timerText(edited, {...paused(WALL, MINUTE), timer: held}, after(HOUR)),
    ).toBe('9:00');
    expect(timerText(edited, running(0), after(MINUTE))).toBe('1:05');
  });

  it('ticks by the held kind, so an edit to a clock does not stop it', () => {
    expect(isTimerTicking(timer({kind: 'clock'}), undefined)).toBe(true);
    expect(
      isTimerTicking(timer({kind: 'clock'}), {...running(0), timer: held}),
    ).toBe(true);
    expect(
      isTimerTicking(timer({kind: 'clock'}), {...paused(WALL, 0), timer: held}),
    ).toBe(false);
  });
});
