import {expect, it} from 'vitest';
import {applySettingsDeletionDelta} from '@main/store/settings/settingsDeletionDelta';

it('restores repeated references in their original order around later additions', () => {
  const current = {ids: ['A', 'A', 'later']};
  const after = {ids: ['A', 'A']};
  const before = {ids: ['A', 'X', 'A']};
  const undo = applySettingsDeletionDelta(current, after, before);
  expect(undo).toEqual({ok: true, value: {ids: ['A', 'X', 'A', 'later']}});
  if (!undo.ok) throw new Error('Undo failed');
  expect(applySettingsDeletionDelta(undo.value, before, after)).toEqual({
    ok: true,
    value: current,
  });
});

it('preserves unrelated row edits and refuses a replacement with the deleted identity', () => {
  const before = {
    rows: [
      {id: 'one', name: 'Deleted'},
      {id: 'two', name: 'Original'},
    ],
  };
  const after = {rows: [{id: 'two', name: 'Original'}]};
  expect(
    applySettingsDeletionDelta(
      {rows: [{id: 'two', name: 'Changed'}]},
      after,
      before,
    ),
  ).toEqual({
    ok: true,
    value: {
      rows: [
        {id: 'one', name: 'Deleted'},
        {id: 'two', name: 'Changed'},
      ],
    },
  });
  expect(
    applySettingsDeletionDelta(
      {
        rows: [
          {id: 'one', name: 'Replacement'},
          {id: 'two', name: 'Original'},
        ],
      },
      after,
      before,
    ),
  ).toEqual({ok: false});
});

const timers = {
  timers: [
    {id: 't1', name: '설교'},
    {id: 't2', name: '찬양'},
  ],
  macros: [{id: 'm', actions: ['t1', 'x']}],
};
const withoutTimer = {
  timers: [{id: 't2', name: '찬양'}],
  macros: [{id: 'm', actions: ['x']}],
};

it('puts a deleted row back with its references inside other rows, around later edits', () => {
  const later = {
    timers: [{id: 't2', name: '찬양 2'}],
    macros: [{id: 'm', actions: ['x', 'y']}],
  };

  expect(applySettingsDeletionDelta(later, withoutTimer, timers)).toEqual({
    ok: true,
    value: {
      timers: [
        {id: 't1', name: '설교'},
        {id: 't2', name: '찬양 2'},
      ],
      macros: [{id: 'm', actions: ['t1', 'x', 'y']}],
    },
  });
});

it('deletes the row and its references again on redo and keeps later edits', () => {
  const restored = {
    timers: [
      {id: 't1', name: '설교'},
      {id: 't2', name: '찬양 2'},
    ],
    macros: [{id: 'm', actions: ['t1', 'x', 'y']}],
  };

  expect(applySettingsDeletionDelta(restored, timers, withoutTimer)).toEqual({
    ok: true,
    value: {
      timers: [{id: 't2', name: '찬양 2'}],
      macros: [{id: 'm', actions: ['x', 'y']}],
    },
  });
});

it.each([
  {
    name: 'the row to delete again was renamed',
    current: {...timers, timers: [{id: 't1', name: '말씀'}, timers.timers[1]]},
  },
  {
    name: 'the row to delete again is gone',
    current: {...timers, timers: [timers.timers[1]]},
  },
  {
    name: 'the row that held a reference is gone',
    current: {...timers, macros: []},
  },
  {
    name: 'the list became something else',
    current: {...timers, macros: 'none'},
  },
  {
    name: 'the field that changed was removed',
    current: {timers: timers.timers},
  },
])('refuses a redo when $name', ({current}) => {
  expect(applySettingsDeletionDelta(current, timers, withoutTimer)).toEqual({
    ok: false,
  });
});

it.each([
  {
    name: 'right after the value that came before it',
    current: ['A', 'B', 'D'],
    expected: ['A', 'B', 'C', 'D'],
  },
  {
    name: 'at the end when the value before it is gone',
    current: ['A', 'D'],
    expected: ['A', 'D', 'C'],
  },
])('puts a deleted last value back $name', ({current, expected}) => {
  expect(
    applySettingsDeletionDelta(
      {ids: current},
      {ids: ['A', 'B']},
      {ids: ['A', 'B', 'C']},
    ),
  ).toEqual({ok: true, value: {ids: expected}});
});

it('puts the values of an emptied list back before later ones', () => {
  expect(
    applySettingsDeletionDelta({ids: ['later']}, {ids: []}, {ids: ['A', 'B']}),
  ).toEqual({ok: true, value: {ids: ['A', 'B', 'later']}});
});
