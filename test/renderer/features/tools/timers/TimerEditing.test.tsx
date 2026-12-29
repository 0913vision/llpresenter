import {settingsDocument} from '@fixtures/core/settingsDocument';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {stageFixture} from '@fixtures/renderer/features/tools/stageTesting';
import {TimerRowEditor} from '@renderer/features/tools/timers/TimerRowEditor';
import {QuickRowEditor} from '@renderer/features/quick/QuickEditing';
import {quickItem} from '@fixtures/renderer/features/tools/quickTesting';
import {renderedToolMenuRows} from '@fixtures/renderer/features/tools/toolMenuTesting';
import type {LlpApi} from '@contracts/ipc/api';
import {createTimerId} from '@core/schema/common/ids';
import type {Timer} from '@core/schema/tools/timers';

afterEach(() => {
  cleanup();
  delete window.llp;
  vi.restoreAllMocks();
});
const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const timers = [
  {id, name: '점검', kind: 'countdown', duration: 60},
  {id: other, name: '시계', kind: 'clock'},
];
function setup(items: readonly object[] = timers) {
  const f = stageFixture();
  const d = settingsDocument('timers', {timers: items});
  f.documents.set('timers', d);
  f.edit.mockImplementation(edit => {
    if (edit.type !== 'settings.update' || edit.name !== 'timers') {
      throw new Error('Unexpected edit');
    }
    f.push(settingsDocument('timers', edit.value, edit.baseRevision + 1));
    return Promise.resolve({
      ok: true,
      value: {id: 'timers', revision: edit.baseRevision + 1},
    });
  });
  return f;
}
function written(f: ReturnType<typeof setup>) {
  const edit = f.edit.mock.calls[0]?.[0];
  if (edit?.type !== 'settings.update' || edit.name !== 'timers') {
    throw new Error('No timer update was written');
  }
  return edit.value.timers;
}
function quickRow(api: LlpApi, timer: Timer | undefined) {
  return (
    <QuickRowEditor
      api={api}
      onProblem={vi.fn()}
      full={false}
      timersFull={false}
      item={quickItem('timer')}
      timer={timer}
      locked={false}
      save={vi.fn(async () => true)}
      onDelete={vi.fn()}
    >
      <button>항목</button>
    </QuickRowEditor>
  );
}

it.each([undefined, '2028-02-29'])(
  'saves a daily target from quick editing with initial date %s',
  async date => {
    const timer: Timer = {
      id: createTimerId(id),
      name: 'Target',
      kind: 'countdownTo',
      time: '12:00',
      ...(date ? {date} : {}),
    };
    const f = setup([timer]);
    render(quickRow(window.llp ?? mockLlpApi(), timer));
    fireEvent.keyDown(screen.getByRole('button', {name: '항목'}), {
      key: 'F10',
      shiftKey: true,
    });
    fireEvent.click(screen.getByRole('menuitem', {name: '수정…'}));
    const field = await screen.findByRole('textbox', {name: '날짜'});
    expect(field).toHaveProperty('value', date ?? '');
    fireEvent.change(field, {target: {value: ''}});
    fireEvent.change(screen.getByRole('textbox', {name: '시각'}), {
      target: {value: '00:00'},
    });
    fireEvent.click(screen.getByRole('button', {name: '확인'}));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(written(f)).toEqual([
      {id, name: 'Target', kind: 'countdownTo', time: '00:00', overrun: true},
    ]);
    expect(written(f)[0]).not.toHaveProperty('date');
  },
);

it('opens the timer a 빠른 실행 row refers to and saves it under the same id', async () => {
  const f = setup();
  const timer: Timer = {
    id: createTimerId(id),
    name: '점검',
    kind: 'countdown',
    duration: 60,
  };
  render(quickRow(window.llp ?? mockLlpApi(), timer));
  fireEvent.keyDown(screen.getByRole('button', {name: '항목'}), {
    key: 'F10',
    shiftKey: true,
  });
  expect(
    renderedToolMenuRows(screen.getByRole('menu', {name: '빠른 실행 항목'})),
  ).toEqual(['수정…', '이름 바꾸기…', '|', '복제', '|', '삭제']);
  fireEvent.click(screen.getByRole('menuitem', {name: '수정…'}));
  await screen.findByRole('dialog', {name: '타이머 수정'});
  fireEvent.click(screen.getByRole('button', {name: '타이머 종류'}));
  fireEvent.click(screen.getByRole('menuitemradio', {name: '경과'}));
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(f.edit).toHaveBeenCalledOnce();
  expect(written(f)).toEqual([
    {id, name: '점검', kind: 'elapsed', start: 60},
    timers[1],
  ]);
});

it('says why a 빠른 실행 timer row cannot be edited when its timer is missing', () => {
  setup();
  render(quickRow(window.llp ?? mockLlpApi(), undefined));
  fireEvent.keyDown(screen.getByRole('button', {name: '항목'}), {
    key: 'F10',
    shiftKey: true,
  });
  const row = screen.getByRole('menuitem', {name: '수정…'});
  expect(row.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(row);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it.each([
  [undefined, undefined],
  ['2026-10-19', undefined],
  ['2026-10-27', '2026-10-27'],
  ['2026-10-26', '2026-10-26'],
] as const)('saves a changed row time with date %s as %s', (date, expected) => {
  vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 9, 26, 10).getTime());
  const save = vi.fn().mockResolvedValue(true);
  const timer: Timer = {
    id: createTimerId(id),
    name: 'Target',
    kind: 'countdownTo',
    time: '11:00',
    ...(date ? {date} : {}),
  };
  render(
    <TimerRowEditor
      name={timer.name}
      timer={timer}
      locked={false}
      onSave={save}
      onClose={vi.fn()}
    />,
  );
  const field = screen.getByRole('textbox', {name: '시간'});
  fireEvent.change(field, {target: {value: '00:00'}});
  fireEvent.keyDown(field, {key: 'Enter'});
  expect(save).toHaveBeenCalledExactlyOnceWith('Target', {
    kind: 'countdownTo',
    time: '00:00',
    overrun: true,
    ...(expected ? {date: expected} : {}),
  });
  if (!expected) expect(save.mock.calls[0]?.[1]).not.toHaveProperty('date');
});

it('creates a daily row without a date', () => {
  const save = vi.fn().mockResolvedValue(true);
  render(
    <TimerRowEditor
      name="Target"
      kind="countdownTo"
      locked={false}
      onSave={save}
      onClose={vi.fn()}
    />,
  );
  fireEvent.keyDown(screen.getByRole('textbox', {name: '시간'}), {
    key: 'Enter',
  });
  expect(save).toHaveBeenCalledExactlyOnceWith('Target', {
    kind: 'countdownTo',
    time: '12:00',
    overrun: true,
  });
  expect(save.mock.calls[0]?.[1]).not.toHaveProperty('date');
});
