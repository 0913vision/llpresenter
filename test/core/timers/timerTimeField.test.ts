import {expect, it} from 'vitest';
import {MAX_TIMER_SECONDS} from '@core/schema/tools/timers';
import {parseTimerField, stepTimerTime} from '@core/timers/timerTimeField';

const defaults = {date: '2028-02-29', overrun: false};

it.each([
  ['150', 150],
  ['300', 300],
  ['5', 5],
  ['3600', 3600],
  ['9007199254740', 9007199254740],
  ['2:30', 150],
  ['00:01', 1],
  ['90', 90],
  ['7:00', 420],
  ['1:30:00', 5400],
  ['0:00:30', 30],
  ['100:00', 6000],
  [' 1:02:03 ', 3723],
  [' 7:00 ', 420],
  [' 90 ', 90],
])('reads countdown text %s as %i seconds', (text, duration) => {
  expect(parseTimerField('countdown', text, defaults)).toEqual({
    configuration: {kind: 'countdown', duration, overrun: false},
  });
});

const formatReason =
  '시간을 초 단위 숫자, 분:초 또는 시:분:초 형식으로 입력하십시오.';

it.each([
  ['', formatReason],
  ['abc', formatReason],
  ['1:5', formatReason],
  ['1:2:03', formatReason],
  ['1:02:3', formatReason],
  ['1:02:03:04', formatReason],
  ['0', '시간을 0보다 크게 지정하십시오.'],
  ['0:00', '시간을 0보다 크게 지정하십시오.'],
  ['-5', '초는 0 이상으로 입력하십시오.'],
  ['-5:00', '분은 0 이상으로 입력하십시오.'],
  ['9007199254741', '시간이 너무 깁니다.'],
  ['99:99', '초는 0에서 59 사이로 입력하십시오.'],
  ['1:00:60', '초는 0에서 59 사이로 입력하십시오.'],
  ['1:60:00', '분은 0에서 59 사이로 입력하십시오.'],
])('explains why countdown text %s is invalid', (text, reason) => {
  expect(parseTimerField('countdown', text, defaults)).toEqual({reason});
});

it('applies the duration cap to hours', () => {
  const hours = Math.floor(MAX_TIMER_SECONDS / 3600);
  const minutes = String(Math.floor(MAX_TIMER_SECONDS / 60) % 60).padStart(
    2,
    '0',
  );
  const seconds = MAX_TIMER_SECONDS % 60;
  const atLimit = `${hours}:${minutes}:${String(seconds).padStart(2, '0')}`;
  const aboveLimit = `${hours}:${minutes}:${String(seconds + 1).padStart(2, '0')}`;
  expect(parseTimerField('countdown', atLimit, defaults)).toHaveProperty(
    'configuration.duration',
    MAX_TIMER_SECONDS,
  );
  expect(parseTimerField('countdown', aboveLimit, defaults)).toEqual({
    reason: '시간이 너무 깁니다.',
  });
});

it('accepts zero for an elapsed start', () => {
  expect(parseTimerField('elapsed', '0', defaults)).toEqual({
    configuration: {kind: 'elapsed', start: 0},
  });
});

it('accepts a daily time and rejects an invalid supplied date', () => {
  expect(parseTimerField('countdownTo', '00:00', {overrun: true})).toEqual({
    configuration: {kind: 'countdownTo', time: '00:00', overrun: true},
  });
  expect(
    parseTimerField('countdownTo', '00:00', {...defaults, date: ''}),
  ).toHaveProperty('reason');
});

it('uses a clock time with the supplied date', () => {
  expect(parseTimerField('countdownTo', ' 09:30 ', defaults)).toEqual({
    configuration: {
      kind: 'countdownTo',
      date: '2028-02-29',
      time: '09:30',
      overrun: false,
    },
  });
});

it.each(['9:30', '24:00', '09:60', '2028-02-29 09:30'])(
  'rejects invalid clock time %s',
  text => {
    expect(parseTimerField('countdownTo', text, defaults)).toHaveProperty(
      'reason',
    );
  },
);

it.each([
  [{text: '02:30', caret: 1}, 1, {text: '3:30', caret: 0}],
  [{text: '02:30', caret: 2}, -1, {text: '1:30', caret: 1}],
  [{text: '02:30', caret: 3}, 1, {text: '2:31', caret: 2}],
  [{text: '02:59', caret: 4}, 1, {text: '3:00', caret: 3}],
  [{text: '99:40', caret: 1}, 1, {text: '1:40:40', caret: 3}],
  [{text: '2:30', caret: 1}, 1, {text: '3:30', caret: 1}],
  [{text: '2', caret: 1}, 1, {text: '1:02', caret: 1}],
  [{text: '00:30', caret: 1}, -1, {text: '0:30', caret: 0}],
  [{text: '1:00:00', caret: 1}, 1, {text: '2:00:00', caret: 1}],
  [{text: '1:00:00', caret: 3}, 1, {text: '1:01:00', caret: 3}],
  [{text: '59:59', caret: 5}, 1, {text: '1:00:00', caret: 7}],
] as const)('steps %j by %i to %j', (field, direction, next) => {
  const {configuration} = parseTimerField('countdown', field.text, defaults);
  if (configuration?.kind !== 'countdown') throw Error('Missing countdown');
  expect(stepTimerTime(configuration, field, direction)).toEqual(next);
});

it('stops at the countdown minimum when stepping down', () => {
  const configuration = {
    kind: 'countdown',
    duration: 1,
    overrun: false,
  } as const;
  expect(stepTimerTime(configuration, {text: '00:01', caret: 5}, -1)).toEqual({
    text: '0:01',
    caret: 4,
  });
});

it('steps clock hours and minutes across midnight', () => {
  const configuration = {
    kind: 'countdownTo',
    date: defaults.date,
    time: '23:30',
    overrun: false,
  } as const;
  expect(stepTimerTime(configuration, {text: '23:30', caret: 1}, 1)).toEqual({
    text: '00:30',
    caret: 1,
  });
  expect(
    stepTimerTime(
      {...configuration, time: '23:59'},
      {text: '23:59', caret: 4},
      1,
    ),
  ).toEqual({
    text: '00:00',
    caret: 4,
  });
});
