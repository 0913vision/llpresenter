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
import {stageFixture} from '@fixtures/renderer/features/tools/stageTesting';
import {TimerTab} from '@renderer/features/tools/timers/TimerTab';
import {MAX_LIVE_TIMERS} from '@core/schema/tools/timerState';
import {resetTooltips} from '@fixtures/renderer/ui/tooltipTesting';
import {QUICK_TIMER_ID} from '@renderer/features/tools/timers/quickTimerDraftWrite';

afterEach(() => {
  resetTooltips();
  cleanup();
  delete window.llp;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
const id = '00000000-0000-4000-8000-000000000001';
function fixture(timers: readonly object[]) {
  const f = stageFixture();
  f.documents.set('timers', settingsDocument('timers', {timers}));
  return f;
}
const countdown = {id, name: '설교', kind: 'countdown', duration: 30};

function writableFixture() {
  const f = fixture([countdown]);
  f.edit.mockImplementation(async edit => {
    if (edit.type !== 'settings.update' || edit.name !== 'timers') {
      throw new Error('Unexpected timer edit');
    }
    const revision = edit.baseRevision + 1;
    f.push(settingsDocument('timers', edit.value, revision));
    return {ok: true, value: {id: 'timers', revision}};
  });
  return f;
}

it('adds a named duration inline and prevents adding a zero duration in draft A', async () => {
  vi.stubEnv('VITE_TIMER_DRAFT', 'a');
  const f = writableFixture();
  render(<TimerTab />);
  await screen.findByRole('group', {name: '설교'});
  fireEvent.click(screen.getByRole('button', {name: '타이머 추가'}));
  const form = within(screen.getByRole('region', {name: '타이머 추가'}));
  const add = form.getByRole('button', {name: '추가'});
  const minutes = form.getByRole('textbox', {name: '분'});
  fireEvent.change(minutes, {target: {value: '0'}});
  fireEvent.click(add);
  expect(f.edit).not.toHaveBeenCalled();

  fireEvent.change(form.getByRole('textbox', {name: '이름'}), {
    target: {value: '  안내  '},
  });
  fireEvent.change(minutes, {target: {value: '10'}});
  fireEvent.click(add);
  expect(
    (await screen.findByRole('group', {name: '안내'})).textContent,
  ).toContain('10:00');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(f.send).not.toHaveBeenCalled();
});

it('starts a preset and replaces it in place while rejecting invalid target times in draft B', async () => {
  vi.stubEnv('VITE_TIMER_DRAFT', 'b');
  const f = writableFixture();
  render(<TimerTab />);
  await screen.findByRole('group', {name: '설교'});
  const strip = within(screen.getByRole('region', {name: '빠른 시작'}));
  fireEvent.click(strip.getByRole('button', {name: '5분'}));
  await waitFor(() =>
    expect(f.send).toHaveBeenCalledExactlyOnceWith({
      type: 'live.batch',
      commands: [
        {type: 'timer.reset', timerId: QUICK_TIMER_ID},
        {type: 'timer.start', timerId: QUICK_TIMER_ID},
      ],
    }),
  );
  expect(screen.getAllByRole('listitem')).toHaveLength(1);

  fireEvent.click(strip.getByRole('button', {name: '시각까지'}));
  const field = strip.getByRole('textbox', {name: '시각'});
  const start = strip.getByRole('button', {name: '시작'});
  fireEvent.change(field, {target: {value: '24:00'}});
  fireEvent.click(start);
  expect(f.edit).toHaveBeenCalledTimes(1);

  fireEvent.change(field, {target: {value: '11:00'}});
  fireEvent.click(start);
  await waitFor(() => expect(f.send).toHaveBeenCalledTimes(2));
  expect(f.edit.mock.lastCall?.[0]).toMatchObject({
    value: {
      timers: [
        countdown,
        {id: QUICK_TIMER_ID, time: '11:00', kind: 'countdownTo'},
      ],
    },
  });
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
  expect(group().textContent).toContain('0:30');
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
  await waitFor(() => expect(group().textContent).toContain('0:25'));
  fireEvent.click(within(group()).getByRole('button', {name: '처음으로'}));
  expect(f.send).toHaveBeenLastCalledWith({type: 'timer.reset', timerId: id});
  expect(f.send).toHaveBeenCalledTimes(3);
  unmount();
  expect(f.count()).toBe(0);
});

it('shows each configured kind and gives a clock no start or reset controls', async () => {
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
  expect(screen.getByRole('group', {name: '목표'}).textContent).toContain(
    '2026-10-28 12:00까지',
  );
  expect(
    screen.getByRole('group', {name: '경과 타이머'}).textContent,
  ).toContain('0:15');
});

it.each([
  [30, '30초'],
  [60, '1분'],
  [150, '2분 30초'],
])('names a %i second countdown %s', async (duration, text) => {
  fixture([{...countdown, duration}]);
  render(<TimerTab />);
  const group = await screen.findByRole('group', {name: '설교'});
  expect(group.textContent).toContain(text);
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
  const add = screen.getByRole('button', {name: '타이머 추가'});
  await waitFor(() =>
    expect(add.getAttribute('aria-disabled')).not.toBe('true'),
  );
  fireEvent.click(add);
  fireEvent.change(screen.getByRole('textbox', {name: '초'}), {
    target: {value: '10'},
  });
  fireEvent.click(screen.getByRole('button', {name: '추가'}));
  expect(await screen.findByRole('group', {name: '타이머 1'})).toBeDefined();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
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
  fireEvent.click(screen.getByRole('button', {name: '타이머 추가'}));
  expect(screen.queryByRole('dialog')).toBeNull();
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
