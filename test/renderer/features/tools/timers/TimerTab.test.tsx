import {settingsDocument} from '@fixtures/core/settingsDocument';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import userEvent from '@testing-library/user-event';
import {stageFixture} from '@fixtures/renderer/features/tools/stageTesting';
import {TimerTab} from '@renderer/features/tools/timers/TimerTab';
import {MAX_LIVE_TIMERS} from '@core/schema/tools/timerState';
import {resetTooltips} from '@fixtures/renderer/ui/tooltipTesting';

afterEach(() => {
  resetTooltips();
  cleanup();
  delete window.llp;
  vi.restoreAllMocks();
});
const id = '00000000-0000-4000-8000-000000000001';
function fixture(timers: readonly object[]) {
  const f = stageFixture();
  f.documents.set('timers', settingsDocument('timers', {timers}));
  return f;
}
const countdown = {id, name: '설교', kind: 'countdown', duration: 30};

it('tabs directly from the stage timer to the current row controls and add button', async () => {
  fixture([
    countdown,
    {...countdown, id: '00000000-0000-4000-8000-000000000002', name: '중간'},
    {...countdown, id: '00000000-0000-4000-8000-000000000003', name: '끝'},
  ]);
  render(<TimerTab />);
  const first = await screen.findByRole('group', {name: '설교'});
  const middle = screen.getByRole('group', {name: '중간'});
  const last = screen.getByRole('group', {name: '끝'});
  const user = userEvent.setup();
  act(() => screen.getByLabelText('무대 타이머').focus());
  await user.tab();
  expect(document.activeElement).toBe(
    within(first).getByRole('button', {name: '시작'}),
  );
  await user.keyboard('{ArrowDown}');
  expect(document.activeElement).toBe(
    within(middle).getByRole('button', {name: '시작'}),
  );
  await user.tab();
  expect(document.activeElement).toBe(
    within(middle).getByRole('button', {name: '처음으로'}),
  );
  await user.tab();
  expect(document.activeElement).toBe(
    screen.getByRole('button', {name: '새 타이머…'}),
  );
  for (const row of [first, last]) {
    for (const button of within(row).getAllByRole('button')) {
      expect(button.tabIndex).toBe(-1);
    }
  }
  await user.tab({shift: true});
  await user.keyboard('{End}');
  expect(last.contains(document.activeElement)).toBe(true);
  await user.keyboard('{ArrowUp}{Home}');
  expect(first.contains(document.activeElement)).toBe(true);
});

function writableTimerFixture() {
  const mock = fixture([countdown]);
  mock.edit.mockImplementation(async edit => {
    if (edit.type === 'timer.rename') {
      mock.push(
        settingsDocument(
          'timers',
          {
            timers: [
              {...countdown, ...edit.configuration, name: edit.timerName},
            ],
          },
          2,
        ),
      );
    } else if (edit.type === 'settings.update' && edit.name === 'timers') {
      mock.push(settingsDocument('timers', edit.value, 2));
    } else {
      throw Error('Unexpected timer write');
    }
    return {ok: true, value: {id, revision: 2}};
  });
  return mock;
}

it.each(['이름', '시간'])(
  'returns to the slide grid on Escape from %s even when the add button had focus',
  async name => {
    const mock = writableTimerFixture();
    render(
      <>
        <div data-show-slide-grid="">
          <div role="listbox" aria-label="슬라이드" tabIndex={0} />
        </div>
        <TimerTab />
      </>,
    );
    await screen.findByRole('group', {name: '설교'});
    const add = screen.getByRole('button', {name: '새 타이머…'});
    act(() => add.focus());
    fireEvent.click(add);
    const field = screen.getByRole('textbox', {name});
    act(() => field.focus());
    fireEvent.keyDown(field, {key: 'Escape'});
    expect(document.activeElement).toBe(
      screen.getByRole('listbox', {name: '슬라이드'}),
    );
    expect(mock.edit).not.toHaveBeenCalled();
  },
);

it('adds an inline timer at the end after validation and discards a pending row with Escape', async () => {
  const mock = writableTimerFixture();
  render(
    <>
      <button>Slides</button>
      <TimerTab />
    </>,
  );
  const slides = screen.getByText('Slides');
  await screen.findByRole('group', {name: '설교'});
  const add = screen.getByRole('button', {name: '새 타이머…'});
  act(() => slides.focus());
  fireEvent.click(add);
  const time = screen.getByRole<HTMLInputElement>('textbox', {name: '시간'});
  expect(time.value).toBe('5:00');
  expect(screen.getAllByRole('listitem')[1]?.contains(time)).toBe(true);
  fireEvent.keyDown(screen.getByRole('textbox', {name: '이름'}), {
    key: 'Escape',
  });
  expect(document.activeElement).toBe(slides);
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  expect(mock.edit).not.toHaveBeenCalled();

  fireEvent.click(add);
  const field = screen.getByRole<HTMLInputElement>('textbox', {name: '시간'});
  act(() => field.focus());
  fireEvent.change(field, {target: {value: '00:00'}});
  fireEvent.keyDown(field, {key: 'Enter'});
  expect(field.getAttribute('aria-invalid')).toBe('true');
  expect(document.querySelector('[data-field-bubble]')?.textContent).toBe(
    '시간을 0보다 크게 지정하십시오.',
  );
  expect(mock.edit).not.toHaveBeenCalled();
  fireEvent.change(field, {target: {value: '04:59'}});
  expect(document.querySelector('[data-field-bubble]')).toBeNull();
  field.setSelectionRange(1, 1);
  for (const key of ['ArrowLeft', 'ArrowRight']) {
    expect(fireEvent.keyDown(field, {key})).toBe(true);
    expect(field.value).toBe('04:59');
  }
  fireEvent.keyDown(field, {key: 'ArrowUp'});
  expect(field.value).toBe('5:59');
  expect(field.selectionStart).toBe(0);
  fireEvent.wheel(field, {deltaY: 120});
  expect(field.value).toBe('4:59');
  expect(field.selectionStart).toBe(0);
  field.setSelectionRange(3, 3);
  fireEvent.keyDown(field, {key: 'ArrowUp'});
  expect(field.value).toBe('5:00');
  fireEvent.keyDown(field, {key: 'Enter'});
  expect(await screen.findByRole('group', {name: '타이머 1'})).toBeDefined();
  expect(document.activeElement).toBe(slides);
  expect(mock.edit).toHaveBeenCalledTimes(1);
  const write = mock.edit.mock.lastCall?.[0];
  if (write?.type !== 'settings.update' || write.name !== 'timers') {
    throw Error('Missing timer settings update');
  }
  expect(write.value.timers[0]).toEqual(countdown);
  expect(write.value.timers[1]).toMatchObject({duration: 300});
});

it('selects both fields on keyboard focus and restores the last readable time on blur', async () => {
  const user = userEvent.setup();
  const mock = writableTimerFixture();
  render(<TimerTab />);
  fireEvent.doubleClick(await screen.findByRole('group', {name: '설교'}));
  const name = screen.getByRole<HTMLInputElement>('textbox', {name: '이름'});
  const time = screen.getByRole<HTMLInputElement>('textbox', {name: '시간'});
  await user.tab();
  expect([time.selectionStart, time.selectionEnd]).toEqual([0, 4]);
  fireEvent.change(time, {target: {value: '01:30'}});
  fireEvent.change(time, {target: {value: '01:300'}});
  fireEvent.keyDown(time, {key: 'Enter'});
  expect(document.activeElement).toBe(time);
  expect(time.getAttribute('aria-invalid')).toBe('true');
  const reason = document.getElementById(
    time.getAttribute('aria-describedby') ?? '',
  );
  expect(reason?.textContent).toBeTruthy();
  expect(document.querySelector('[data-field-bubble]')?.textContent).toBe(
    reason?.textContent,
  );
  await user.tab({shift: true});
  expect(document.querySelector('[data-field-bubble]')).toBeNull();
  expect([name.selectionStart, name.selectionEnd]).toEqual([
    0,
    name.value.length,
  ]);
  expect(time.value).toBe('01:30');
  expect(time.getAttribute('aria-invalid')).not.toBe('true');
  expect(mock.edit).not.toHaveBeenCalled();
});

it('ends an unreadable edit on Escape and lets an outside control run without a write', async () => {
  const mock = writableTimerFixture();
  render(<TimerTab />);
  const row = await screen.findByRole('group', {name: '설교'});
  const edit = (): HTMLInputElement => {
    fireEvent.doubleClick(row);
    const time = screen.getByRole<HTMLInputElement>('textbox', {name: '시간'});
    act(() => time.focus());
    fireEvent.change(time, {target: {value: '00:99'}});
    return time;
  };
  fireEvent.keyDown(edit(), {key: 'Escape'});
  expect(row.textContent).toContain('00:30');
  edit();
  const start = within(row).getByRole('button', {name: '시작'});
  fireEvent.pointerDown(start);
  fireEvent.click(start);
  expect(mock.send).toHaveBeenCalledWith({
    type: 'timer.toggle',
    timerId: id,
    off: 'pause',
  });
  expect(screen.queryByRole('form')).toBeNull();
  expect(mock.edit).not.toHaveBeenCalled();
});

it('opens a fresh timer on an add press during an unreadable draft', async () => {
  const mock = writableTimerFixture();
  render(<TimerTab />);
  await screen.findByRole('group', {name: '설교'});
  const add = screen.getByRole('button', {name: '새 타이머…'});
  fireEvent.click(add);
  const time = screen.getByRole<HTMLInputElement>('textbox', {name: '시간'});
  act(() => time.focus());
  fireEvent.change(time, {target: {value: '05:000130'}});
  fireEvent.pointerDown(add);
  fireEvent.click(add);
  expect(
    screen.getByRole<HTMLInputElement>('textbox', {name: '시간'}).value,
  ).toBe('5:00');
  expect(mock.edit).not.toHaveBeenCalled();
});

it('saves an existing row on an outside press and keeps its ID', async () => {
  const mock = writableTimerFixture();
  render(<TimerTab />);
  const row = await screen.findByRole('group', {name: '설교'});
  fireEvent.doubleClick(row);
  fireEvent.change(screen.getByRole('textbox', {name: '이름'}), {
    target: {value: '안내'},
  });
  fireEvent.pointerDown(screen.getByRole('list', {name: '타이머 목록'}));
  await screen.findByRole('group', {name: '안내'});
  expect(mock.edit).toHaveBeenCalledExactlyOnceWith({
    type: 'timer.rename',
    name: 'timers',
    timerId: id,
    timerName: '안내',
  });
});

it('closes an unchanged edit and cancels a kind change without writing', async () => {
  const mock = writableTimerFixture();
  render(<TimerTab />);
  const row = await screen.findByRole('group', {name: '설교'});
  fireEvent.doubleClick(row);
  fireEvent.keyDown(screen.getByRole('textbox', {name: '시간'}), {
    key: 'Enter',
  });
  expect(screen.queryByRole('form')).toBeNull();

  fireEvent.contextMenu(row);
  fireEvent.click(screen.getByRole('menuitem', {name: '종류'}));
  fireEvent.click(await screen.findByRole('menuitemradio', {name: '시계'}));
  fireEvent.keyDown(screen.getByRole('textbox', {name: '이름'}), {
    key: 'Escape',
  });
  expect(screen.queryByRole('form')).toBeNull();
  expect(row.textContent).toBe('설교00:30');
  expect(mock.edit).not.toHaveBeenCalled();
});

it('changes kind from the row menu and rejects a negative elapsed start', async () => {
  const mock = writableTimerFixture();
  render(<TimerTab />);
  const row = await screen.findByRole('group', {name: '설교'});
  expect(row.textContent).toBe('설교00:30');
  fireEvent.contextMenu(row);
  fireEvent.click(screen.getByRole('menuitem', {name: '종류'}));
  fireEvent.click(await screen.findByRole('menuitemradio', {name: '경과'}));
  const time = await screen.findByRole<HTMLInputElement>('textbox', {
    name: '시간',
  });
  expect(time.value).toBe('0:00');
  fireEvent.change(time, {target: {value: '-01:00'}});
  fireEvent.keyDown(time, {key: 'Enter'});
  expect(mock.edit).not.toHaveBeenCalled();
  fireEvent.change(time, {target: {value: '0:15'}});
  fireEvent.keyDown(time, {key: 'Enter'});
  await waitFor(() =>
    expect(mock.edit).toHaveBeenCalledExactlyOnceWith({
      type: 'timer.rename',
      name: 'timers',
      timerId: id,
      timerName: '설교',
      configuration: {kind: 'elapsed', start: 15},
    }),
  );
  await waitFor(() => expect(row.textContent).toBe('설교00:15'));
  fireEvent.contextMenu(row);
  expect(screen.queryByRole('menuitem', {name: '0에 도달하면'})).toBeNull();
});

it('starts, pauses and resets one timer without commanding another', async () => {
  const f = fixture([
    countdown,
    {...countdown, id: '00000000-0000-4000-8000-000000000002', name: '안내'},
  ]);
  const {unmount} = render(<TimerTab />);
  // NOTE(0913vision): The row is found again for each step: a settings
  // answer that comes late may draw it anew.
  const group = () => screen.getByRole('group', {name: '설교'});
  await screen.findByRole('group', {name: '설교'});
  expect(group().textContent).toContain('00:30');
  fireEvent.click(within(group()).getByRole('button', {name: '시작'}));
  expect(f.send).toHaveBeenLastCalledWith({
    type: 'timer.toggle',
    timerId: id,
    off: 'pause',
  });
  act(() =>
    f.live({
      timers: {
        [id]: {
          state: 'running',
          since: performance.timeOrigin + performance.now(),
          day: Date.now(),
          countedMs: 0,
        },
      },
    }),
  );
  fireEvent.click(
    await within(group()).findByRole('button', {name: '일시 정지'}),
  );
  expect(f.send).toHaveBeenLastCalledWith({
    type: 'timer.toggle',
    timerId: id,
    off: 'pause',
  });
  act(() =>
    f.live({
      timers: {
        [id]: {
          state: 'paused',
          at: performance.timeOrigin + performance.now(),
          day: Date.now(),
          wallAt: Date.now(),
          countedMs: 5000,
        },
      },
    }),
  );
  await waitFor(() => expect(group().textContent).toContain('00:25'));
  fireEvent.click(within(group()).getByRole('button', {name: '처음으로'}));
  expect(f.send).toHaveBeenLastCalledWith({type: 'timer.reset', timerId: id});
  expect(f.send).toHaveBeenCalledTimes(3);
  unmount();
  expect(f.count()).toBe(0);
});

it('shows elapsed time and gives a clock no start or reset controls', async () => {
  fixture([
    countdown,
    {
      id: '00000000-0000-4000-8000-000000000002',
      name: '목표',
      kind: 'countdownTo',
      date: '2026-10-28',
      time: '12:00',
    },
    {
      id: '00000000-0000-4000-8000-000000000003',
      name: '경과 타이머',
      kind: 'elapsed',
      start: 15,
    },
    {
      id: '00000000-0000-4000-8000-000000000005',
      name: '현재 시각',
      kind: 'clock',
    },
  ]);
  render(<TimerTab />);
  const clock = await screen.findByRole('group', {name: '현재 시각'});
  expect(within(clock).queryByRole('button')).toBeNull();
  expect(
    screen.getByRole('group', {name: '경과 타이머'}).textContent,
  ).toContain('00:15');
});

it('adds a standalone timer from an empty list, without adding a quick row', async () => {
  vi.spyOn(crypto, 'randomUUID').mockReturnValue(id);
  const f = fixture([]);
  f.edit.mockImplementation(async edit => {
    if (edit.type !== 'settings.update' || edit.name !== 'timers') {
      throw new Error('Unexpected timer edit');
    }
    f.push(settingsDocument('timers', edit.value, 2));
    return {ok: true, value: {id: 'timers', revision: 2}};
  });
  render(<TimerTab />);
  const add = screen.getByRole('button', {name: '새 타이머…'});
  await waitFor(() =>
    expect(add.getAttribute('aria-disabled')).not.toBe('true'),
  );
  expect(screen.getByText('타이머 없음')).toBeDefined();
  fireEvent.click(add);
  expect(screen.queryByText('타이머 없음')).toBeNull();
  const editor = screen.getByRole('form', {name: '새 타이머'});
  fireEvent.change(within(editor).getByRole('textbox', {name: '이름'}), {
    target: {value: '안내 시간'},
  });
  const time = within(editor).getByRole('textbox', {name: '시간'});
  fireEvent.change(time, {target: {value: '150'}});
  fireEvent.keyDown(time, {key: 'Enter'});
  const row = await screen.findByRole('group', {name: '안내 시간'});
  expect(row.textContent).toContain('02:30');
  expect(screen.queryByRole('form')).toBeNull();
  fireEvent.doubleClick(row);
  expect(
    screen.getByRole<HTMLInputElement>('textbox', {name: '시간'}).value,
  ).toBe('2:30');
  expect(f.edit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({name: 'timers'}),
  );
  expect(f.send).not.toHaveBeenCalled();
});

it('disables definition creation on a read-only document', async () => {
  const f = fixture([]);
  const d = f.documents.get('timers');
  if (!d) throw new Error('Missing fixture');
  f.documents.set('timers', {...d, access: 'readOnly'});
  render(<TimerTab />);
  // NOTE(0913vision): The list, the 무대 타이머 picker and its screens.
  await waitFor(() => expect(f.count()).toBe(3));
  fireEvent.click(screen.getByRole('button', {name: '새 타이머…'}));
  expect(screen.queryByRole('form')).toBeNull();
  expect(f.edit).not.toHaveBeenCalled();
});

it('keeps a new start disabled at the live cap while allowing an existing paused timer to resume', async () => {
  const f = fixture([countdown]);
  const runs = Object.fromEntries(
    Array.from({length: MAX_LIVE_TIMERS}, (_, n) => [
      `00000000-0000-4000-8000-${String(n + 1000).padStart(12, '0')}`,
      {state: 'paused', at: 0, wallAt: 0, day: 0, countedMs: 0},
    ]),
  );
  f.live({timers: runs});
  render(<TimerTab />);
  const group = await screen.findByRole('group', {name: '설교'});
  const start = within(group).getByRole('button', {name: '시작'});
  expect(start.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(start);
  expect(f.send).not.toHaveBeenCalled();
  const remaining = Object.fromEntries(Object.entries(runs).slice(1));
  act(() =>
    f.live({
      timers: {
        ...remaining,
        [id]: {state: 'paused', at: 0, wallAt: 0, day: 0, countedMs: 0},
      },
    }),
  );
  // NOTE(0913vision): The live state reaches the button on the next render,
  // which a loaded CI runner can draw after `act` returns (CI run 45509128157).
  await waitFor(() =>
    expect(start.getAttribute('aria-disabled')).not.toBe('true'),
  );
  fireEvent.click(start);
  expect(f.send).toHaveBeenCalledExactlyOnceWith({
    type: 'timer.toggle',
    timerId: id,
    off: 'pause',
  });
});
