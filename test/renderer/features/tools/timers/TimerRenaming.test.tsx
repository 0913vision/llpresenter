import {settingsDocument} from '@fixtures/core/settingsDocument';
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {useLive} from '@renderer/session/live';
import {stageFixture} from '@fixtures/renderer/features/tools/stageTesting';
import {TimerTab} from '@renderer/features/tools/timers/TimerTab';
import {renderedToolMenuRows} from '@fixtures/renderer/features/tools/toolMenuTesting';
import {deferred} from '@fixtures/renderer/features/tools/quickTesting';
import type {EditResult} from '@core/schema/services/contentEdit';

afterEach(() => {
  cleanup();
  delete window.llp;
  vi.restoreAllMocks();
});
const id = '00000000-0000-4000-8000-000000000001';
const timer = {id, name: '기존', kind: 'countdown', duration: 90};
function setup(readOnly = false) {
  const f = stageFixture();
  const d = settingsDocument('timers', {timers: [timer]});
  f.documents.set('timers', readOnly ? {...d, access: 'readOnly'} : d);
  return f;
}
async function open() {
  const contextTarget = await screen.findByRole('group', {name: '기존'});
  fireEvent.contextMenu(contextTarget, {
    clientX: 50,
    clientY: 50,
  });
  expect(contextTarget.hasAttribute('data-menu-target')).toBe(true);
  fireEvent.click(await screen.findByRole('menuitem', {name: '이름 바꾸기'}));
}

it('renames by ID, retains an unsaved draft and keeps the current run unchanged', async () => {
  const f = setup();
  const notice = vi.fn();
  f.live({
    timers: {
      [id]: {state: 'paused', at: 100, countedMs: 5000, day: 0, wallAt: 100},
    },
  });
  const before = useLive.getState().state;
  f.edit.mockImplementation(async edit => {
    if (edit.type !== 'timer.rename') throw Error('Unexpected edit');
    f.push(
      settingsDocument(
        'timers',
        {timers: [{...timer, name: edit.timerName}]},
        2,
      ),
    );
    return {
      ok: false,
      error: {
        reason: 'write-failed',
        message: 'Fixture disk',
        applied: {id, revision: 2},
        unchangedFiles: ['timers.json'],
      },
    };
  });
  render(<TimerTab onProblem={notice} />);
  await open();
  fireEvent.change(screen.getByRole('textbox', {name: '타이머 이름'}), {
    target: {value: ' 설교 '},
  });
  fireEvent.keyDown(screen.getByRole('textbox', {name: '타이머 이름'}), {
    key: 'Enter',
  });
  await waitFor(() =>
    expect(
      screen
        .getByRole('textbox', {name: '타이머 이름'})
        .getAttribute('aria-invalid'),
    ).toBe('true'),
  );
  expect(screen.getByRole('textbox', {name: '타이머 이름'})).toHaveProperty(
    'value',
    ' 설교 ',
  );
  expect(f.edit).toHaveBeenCalledExactlyOnceWith({
    type: 'timer.rename',
    name: 'timers',
    timerId: id,
    timerName: '설교',
  });
  expect(screen.getByRole('group', {name: '설교'}).textContent).toContain(
    '1:25',
  );
  expect(useLive.getState().state).toBe(before);
  expect(f.send).not.toHaveBeenCalled();
  expect(notice).toHaveBeenCalledWith(
    expect.objectContaining({title: '타이머 이름을 저장할 수 없습니다.'}),
  );
});

it('closes an unchanged name without saving and leaves a refused rename open', async () => {
  const f = setup();
  f.edit.mockResolvedValue({
    ok: false,
    error: {reason: 'read-only', message: 'Fixture access'},
  });
  render(<TimerTab />);
  await open();
  fireEvent.keyDown(screen.getByRole('textbox', {name: '타이머 이름'}), {
    key: 'Enter',
  });
  expect(f.edit).not.toHaveBeenCalled();
  expect(screen.queryByRole('textbox', {name: '타이머 이름'})).toBeNull();
  await open();
  fireEvent.change(screen.getByRole('textbox', {name: '타이머 이름'}), {
    target: {value: '  '},
  });
  expect(
    screen
      .getByRole('textbox', {name: '타이머 이름'})
      .getAttribute('aria-invalid'),
  ).toBe('true');
  fireEvent.keyDown(screen.getByRole('textbox', {name: '타이머 이름'}), {
    key: 'Enter',
  });
  expect(f.edit).not.toHaveBeenCalled();
  await open();
  fireEvent.change(screen.getByRole('textbox', {name: '타이머 이름'}), {
    target: {value: '설교'},
  });
  fireEvent.keyDown(screen.getByRole('textbox', {name: '타이머 이름'}), {
    key: 'Enter',
  });
  await waitFor(() => expect(f.log).toHaveBeenCalledOnce());
  expect(screen.getByRole('textbox', {name: '타이머 이름'})).toBeDefined();
  fireEvent.keyDown(screen.getByRole('textbox', {name: '타이머 이름'}), {
    key: 'Escape',
  });
  expect(screen.queryByRole('textbox', {name: '타이머 이름'})).toBeNull();
});

it('opens the complete read-only timer menu with disabled commands', async () => {
  const f = setup(true);
  render(<TimerTab />);
  fireEvent.contextMenu(await screen.findByRole('group', {name: '기존'}));
  const menu = screen.getByRole('menu', {name: '타이머'});
  expect(renderedToolMenuRows(menu)).toEqual([
    '수정…',
    '|',
    '종류',
    '0에 도달하면',
    '이름 바꾸기',
    '|',
    '복제',
    '|',
    '삭제',
  ]);
  for (const row of within(menu).getAllByRole('menuitem')) {
    expect(row.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(row);
  }
  expect(screen.queryByRole('textbox', {name: '타이머 이름'})).toBeNull();
  expect(f.edit).not.toHaveBeenCalled();
});

it('holds the field while a rename is pending', async () => {
  const f = setup();
  const pending = deferred<EditResult>();
  f.edit.mockReturnValueOnce(pending.promise);
  render(<TimerTab />);
  await open();
  fireEvent.change(screen.getByRole('textbox', {name: '타이머 이름'}), {
    target: {value: '새 이름'},
  });
  fireEvent.keyDown(screen.getByRole('textbox', {name: '타이머 이름'}), {
    key: 'Enter',
  });
  await waitFor(() => expect(f.edit).toHaveBeenCalledOnce());
  const field = screen.getByRole('textbox', {name: '타이머 이름'});
  expect(field).toHaveProperty('readOnly', true);
  fireEvent.keyDown(field, {key: 'Escape'});
  expect(document.activeElement).toBe(field);
  await act(async () => {
    pending.resolve({ok: true, value: {id, revision: 2}});
    await pending.promise;
  });
  await waitFor(() =>
    expect(screen.queryByRole('textbox', {name: '타이머 이름'})).toBeNull(),
  );
});

it('locks an open draft when a newer read-only document arrives', async () => {
  const f = setup();
  render(<TimerTab />);
  await open();
  const input = screen.getByRole('textbox', {name: '타이머 이름'});
  fireEvent.change(input, {target: {value: '설교'}});
  act(() =>
    f.push({
      ...settingsDocument('timers', {timers: [timer]}, 2),
      access: 'readOnly',
    }),
  );
  expect(input).toHaveProperty('readOnly', true);
  fireEvent.keyDown(screen.getByRole('textbox', {name: '타이머 이름'}), {
    key: 'Enter',
  });
  expect(f.edit).not.toHaveBeenCalled();
});

it('keeps an oversized legacy name intact and requires a shorter name before saving', async () => {
  const f = setup();
  const name = '가'.repeat(257);
  f.documents.set(
    'timers',
    settingsDocument('timers', {timers: [{...timer, name}]}),
  );
  render(<TimerTab />);
  fireEvent.contextMenu(await screen.findByRole('group', {name}));
  fireEvent.click(await screen.findByRole('menuitem', {name: '이름 바꾸기'}));
  const input = screen.getByRole('textbox', {name: '타이머 이름'});
  expect(input).toHaveProperty('value', name);
  expect(input.getAttribute('aria-invalid')).toBe('true');
  fireEvent.keyDown(screen.getByRole('textbox', {name: '타이머 이름'}), {
    key: 'Enter',
  });
  expect(f.edit).not.toHaveBeenCalled();
});

it('opens a clock menu by keyboard after list navigation and releases subscriptions', async () => {
  const f = setup();
  f.documents.set(
    'timers',
    settingsDocument('timers', {timers: [{...timer, kind: 'clock'}]}),
  );
  const {unmount} = render(<TimerTab />);
  const group = await screen.findByRole('group', {name: '기존'});
  const list = screen.getByRole('list', {name: '타이머 목록'});
  list.focus();
  fireEvent.keyDown(list, {key: 'End'});
  expect(document.activeElement).toBe(group);
  fireEvent.keyDown(group, {key: 'F10', shiftKey: true});
  fireEvent.click(await screen.findByRole('menuitem', {name: '이름 바꾸기'}));
  expect(screen.getByRole('textbox', {name: '타이머 이름'})).toBeDefined();
  act(() => unmount());
  expect(f.count()).toBe(0);
  expect(f.send).not.toHaveBeenCalled();
});

it('keeps Home and End in the name field without scrolling a long timer list', async () => {
  const f = setup();
  const timers = Array.from({length: 100}, (_, n) => ({
    ...timer,
    id: `00000000-0000-4000-8000-${String(n + 1).padStart(12, '0')}`,
    name: `Timer ${n}`,
  }));
  f.documents.set('timers', settingsDocument('timers', {timers}));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 320, 82),
  );
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(164);
  render(<TimerTab />);
  fireEvent.contextMenu(await screen.findByRole('group', {name: 'Timer 0'}));
  fireEvent.click(await screen.findByRole('menuitem', {name: '이름 바꾸기'}));
  const input = screen.getByRole('textbox', {name: '타이머 이름'});
  const list = screen.getByRole('list', {name: '타이머 목록'});
  fireEvent.change(input, {target: {value: '작성 중인 이름'}});
  for (const key of ['End', 'Home', 'Delete', 'ArrowDown', ' ', 'F1']) {
    const event = createEvent.keyDown(input, {key, cancelable: true});
    fireEvent(input, event);
    expect(event.defaultPrevented).toBe(false);
    expect(list.scrollTop).toBe(0);
    expect(screen.getByRole('textbox', {name: '타이머 이름'})).toBe(input);
    expect(input).toHaveProperty('value', '작성 중인 이름');
    expect(document.activeElement).toBe(input);
  }
});
