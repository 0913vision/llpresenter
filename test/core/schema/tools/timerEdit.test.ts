import {expect, it} from 'vitest';
import {parseSettingsEdit} from '@core/schema/app/settingsDocuments';
import {NAME_LIMIT} from '@core/schema/common/primitives';
import {MAX_TIMER_SECONDS} from '@core/schema/tools/timers';

const edit = {
  type: 'timer.rename',
  name: 'timers',
  timerId: '00000000-0000-4000-8000-000000000001',
  timerName: '설교',
};

it('accepts a bounded targeted rename and normalizes its name', () => {
  expect(
    parseSettingsEdit({...edit, timerName: ' 설교 ', future: true}),
  ).toEqual({ok: true, value: edit});
  expect(
    parseSettingsEdit({...edit, timerName: '가'.repeat(NAME_LIMIT)}).ok,
  ).toBe(true);
});

it.each([
  {kind: 'countdown', duration: 60, overrun: false},
  {kind: 'countdownTo', time: '12:00', overrun: true},
  {kind: 'countdownTo', date: '2028-02-29', time: '12:00', overrun: true},
  {kind: 'elapsed', start: 0},
  {kind: 'clock'},
])('accepts an inline rename with $kind configuration', configuration => {
  expect(parseSettingsEdit({...edit, configuration})).toEqual({
    ok: true,
    value: {...edit, configuration},
  });
});

it.each([
  {kind: 'countdown', duration: 0, overrun: true},
  {kind: 'countdown', duration: 1.5, overrun: true},
  {kind: 'countdown', duration: MAX_TIMER_SECONDS + 1, overrun: true},
  {kind: 'countdownTo', date: '', time: '12:00', overrun: false},
  {kind: 'countdownTo', date: '2027-02-29', time: '12:00', overrun: false},
  {kind: 'countdownTo', date: '2028-02-29', time: '24:00', overrun: false},
  {kind: 'elapsed', start: -1},
])('rejects an invalid inline configuration: %j', configuration => {
  expect(parseSettingsEdit({...edit, configuration}).ok).toBe(false);
});

it.each([
  {...edit, name: 'quick'},
  {...edit, timerId: 'timer'},
  {...edit, timerId: undefined},
  {...edit, timerName: ''},
  {...edit, timerName: '  '},
  {...edit, timerName: null},
  {...edit, timerName: 1},
  {...edit, timerName: '가'.repeat(NAME_LIMIT + 1)},
])('rejects malformed rename: %j', value => {
  expect(parseSettingsEdit(value).ok).toBe(false);
});
