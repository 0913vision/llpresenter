import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {TimerDialog} from '@renderer/features/tools/timers/TimerDialog';
import type {TimerConfiguration} from '@core/timers';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function change(label: string, value: string) {
  return fireEvent.change(screen.getByRole('textbox', {name: label}), {
    target: {value},
  });
}
function choose(name: string) {
  fireEvent.click(screen.getByRole('button', {name: '타이머 종류'}));
  fireEvent.click(screen.getByRole('menuitemradio', {name}));
}
function setup(locked = false) {
  const save = vi.fn().mockResolvedValue(true);
  const close = vi.fn();
  render(
    <TimerDialog
      initial={{kind: 'countdown', duration: 300, overrun: true}}
      locked={locked}
      onSave={save}
      onClose={close}
    />,
  );
  return {save, close};
}

it('requires a positive countdown and saves its overrun choice', async () => {
  const f = setup();
  change('분', '0');
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(f.save).not.toHaveBeenCalled();
  change('초', '60');
  expect(
    screen.getByRole('textbox', {name: '초'}).getAttribute('aria-invalid'),
  ).toBe('true');
  change('분', '2');
  change('초', '5');
  fireEvent.click(screen.getByRole('radio', {name: '정지'}));
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(f.save).toHaveBeenCalledExactlyOnceWith({
    kind: 'countdown',
    duration: 125,
    overrun: false,
  });
  await waitFor(() => expect(f.close).toHaveBeenCalledOnce());
});

it('starts with an empty date and saves a daily target', async () => {
  const f = setup();
  choose('날짜와 시각');
  expect(screen.getByRole('textbox', {name: '날짜'})).toHaveProperty(
    'value',
    '',
  );
  change('시각', '00:00');
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(f.save).toHaveBeenCalledExactlyOnceWith({
    kind: 'countdownTo',
    time: '00:00',
    overrun: true,
  });
  await waitFor(() => expect(f.close).toHaveBeenCalledOnce());
});

it('rejects nonexistent dates and invalid local times before saving a dated target', async () => {
  const f = setup();
  choose('날짜와 시각');
  change('날짜', '2027-02-29');
  change('시각', '24:00');
  expect(
    screen.getByRole('textbox', {name: '날짜'}).getAttribute('aria-invalid'),
  ).toBe('true');
  expect(
    screen.getByRole('textbox', {name: '시각'}).getAttribute('aria-invalid'),
  ).toBe('true');
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(f.save).not.toHaveBeenCalled();
  change('날짜', '2028-02-29');
  change('시각', '23:59');
  fireEvent.click(screen.getByRole('radio', {name: '정지'}));
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(f.save).toHaveBeenCalledExactlyOnceWith({
    kind: 'countdownTo',
    date: '2028-02-29',
    time: '23:59',
    overrun: false,
  });
  await waitFor(() => expect(f.close).toHaveBeenCalledOnce());
});

it('allows elapsed zero, blocks invalid duration and preserves a draft across kind switches', async () => {
  const f = setup();
  choose('경과');
  expect(screen.queryByRole('radio', {name: '계속'})).toBeNull();
  expect(
    screen.getByRole('button', {name: '확인'}).getAttribute('aria-disabled'),
  ).not.toBe('true');
  change('초', '-1');
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(f.save).not.toHaveBeenCalled();
  change('분', '1');
  change('초', '15');
  choose('시계');
  expect(screen.queryByRole('textbox')).toBeNull();
  choose('경과');
  expect(screen.getByRole('textbox', {name: '초'})).toHaveProperty(
    'value',
    '15',
  );
  change('분', '0');
  change('초', '0');
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(f.save).toHaveBeenCalledExactlyOnceWith({kind: 'elapsed', start: 0});
  await waitFor(() => expect(f.close).toHaveBeenCalledOnce());
});

it('saves a clock without hidden duration fields and leaves a refused save open', async () => {
  const f = setup();
  f.save.mockResolvedValue(false);
  choose('시계');
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(f.save).toHaveBeenCalledExactlyOnceWith({kind: 'clock'});
  await Promise.resolve();
  expect(f.close).not.toHaveBeenCalled();
});

it('blocks saving and kind changes when locked and cancels without saving', () => {
  const f = setup(true);
  fireEvent.click(screen.getByRole('button', {name: '타이머 종류'}));
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(f.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', {name: '취소'}));
  expect(f.close).toHaveBeenCalledOnce();
});

it('starts an edit with the configured countdown and overrun choice', async () => {
  const initial: TimerConfiguration = {
    kind: 'countdown',
    duration: 125,
    overrun: false,
  };
  const save = vi.fn().mockResolvedValue(true);
  const close = vi.fn();
  render(
    <TimerDialog
      initial={initial}
      locked={false}
      onSave={save}
      onClose={close}
    />,
  );
  expect(screen.getByRole('dialog', {name: '타이머 수정'})).toBeDefined();
  expect(screen.getByRole('textbox', {name: '분'})).toHaveProperty(
    'value',
    '2',
  );
  expect(screen.getByRole('textbox', {name: '초'})).toHaveProperty(
    'value',
    '5',
  );
  expect(
    screen.getByRole('radio', {name: '정지'}).getAttribute('aria-checked'),
  ).toBe('true');
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(save).toHaveBeenCalledExactlyOnceWith(initial);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
});

it('prefills a dated target and validates changes before saving', () => {
  const initial = {
    kind: 'countdownTo',
    date: '2028-02-29',
    time: '23:59',
    overrun: true,
  } satisfies TimerConfiguration;
  const save = vi.fn().mockResolvedValue(false);
  render(
    <TimerDialog
      initial={initial}
      locked={false}
      onSave={save}
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByRole('textbox', {name: '날짜'})).toHaveProperty(
    'value',
    initial.date,
  );
  expect(screen.getByRole('textbox', {name: '시각'})).toHaveProperty(
    'value',
    initial.time,
  );
  expect(
    screen.getByRole('radio', {name: '계속'}).getAttribute('aria-checked'),
  ).toBe('true');
  change('날짜', '2027-02-29');
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(save).not.toHaveBeenCalled();
  change('날짜', initial.date);
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(save).toHaveBeenCalledExactlyOnceWith(initial);
});

it.each([
  {kind: 'elapsed', start: 0},
  {kind: 'elapsed', start: 3661},
  {kind: 'clock'},
] satisfies TimerConfiguration[])(
  'prefills and saves $kind settings',
  initial => {
    const save = vi.fn().mockResolvedValue(true);
    render(
      <TimerDialog
        initial={initial}
        locked={false}
        onSave={save}
        onClose={vi.fn()}
      />,
    );
    if (initial.kind === 'elapsed') {
      expect(screen.getByRole('textbox', {name: '분'})).toHaveProperty(
        'value',
        String(Math.floor(initial.start / 60)),
      );
      expect(screen.getByRole('textbox', {name: '초'})).toHaveProperty(
        'value',
        String(initial.start % 60),
      );
    } else {
      expect(screen.queryByRole('textbox')).toBeNull();
    }
    fireEvent.click(screen.getByRole('button', {name: '확인'}));
    expect(save).toHaveBeenCalledExactlyOnceWith(initial);
  },
);

it('does not silently round a saved fractional countdown', () => {
  const save = vi.fn().mockResolvedValue(true);
  render(
    <TimerDialog
      initial={{kind: 'countdown', duration: 1.5, overrun: true}}
      locked={false}
      onSave={save}
      onClose={vi.fn()}
    />,
  );
  const seconds = screen.getByRole('textbox', {name: '초'});
  expect(seconds).toHaveProperty('value', '1.5');
  expect(seconds.getAttribute('aria-invalid')).toBe('true');
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(save).not.toHaveBeenCalled();
  change('초', '2');
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(save).toHaveBeenCalledExactlyOnceWith({
    kind: 'countdown',
    duration: 2,
    overrun: true,
  });
});
