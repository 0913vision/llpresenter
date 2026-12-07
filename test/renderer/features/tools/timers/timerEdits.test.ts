import {describe, expect, it, vi} from 'vitest';
import {parseSettingsDocument} from '@core/schema/app/settingsDocuments';
import {createTimerId} from '@core/schema/common/ids';
import {
  MAX_TIMER_DEFINITIONS,
  MAX_TIMER_SECONDS,
} from '@core/schema/tools/timers';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {pendingWritesOf} from '@renderer/platform/documents/pendingWrites';
import {deferred} from '@fixtures/renderer/features/tools/quickTesting';
import {
  deleteTimer,
  renameTimer,
  saveNewTimer,
  saveTimerOverrun,
} from '@renderer/features/tools/timers/timerEdits';
import type {EditResult} from '@core/schema/services/contentEdit';
import type {TimerConfiguration} from '@core/timers/timerConfiguration';

const id = createTimerId('00000000-0000-4000-8000-000000000001');
const fields = {
  kind: 'countdown' as const,
  name: '타이머 2',
  id,
  duration: 30,
  overrun: false,
};
const configurations: readonly TimerConfiguration[] = [
  {kind: 'countdownTo', date: '2028-02-29', time: '23:59', overrun: false},
  {kind: 'elapsed', start: 0},
  {kind: 'elapsed', start: 75},
  {kind: 'clock'},
];
function document(
  timers: readonly object[] = [],
  access = 'editable',
  revision = 1,
) {
  const parsed = parseSettingsDocument({
    name: 'timers',
    revision,
    access,
    value: {
      format: 'llsettings.timers',
      schemaVersion: 1,
      timers,
      future: {kept: true},
    },
  });
  if (!parsed.ok || parsed.value.name !== 'timers') {
    throw new Error('Invalid timer fixture');
  }
  return parsed.value;
}

it('adds a separately named definition and keeps unknown fields', async () => {
  const value = document([
    {
      id: '00000000-0000-4000-8000-000000000002',
      kind: 'clock',
      name: '타이머 1',
      future: 'kept',
    },
  ]);
  const edit = vi
    .fn()
    .mockResolvedValue({ok: true, value: {id: 'timers', revision: 2}});
  const api = mockLlpApi({settings: {get: async () => value, edit}});
  await expect(saveNewTimer(api, fields)).resolves.toMatchObject({
    ok: true,
  });
  expect(edit).toHaveBeenCalledExactlyOnceWith({
    type: 'settings.update',
    name: 'timers',
    baseRevision: 1,
    value: {
      ...value.value,
      timers: [...value.value.timers, fields],
    },
  });
});

it.each(configurations)(
  'creates and recognizes an identical $kind definition without changing existing timers',
  async configuration => {
    const old = {
      id: '00000000-0000-4000-8000-000000000002',
      name: 'Legacy',
      kind: 'countdown',
      duration: 90,
      future: true,
    };
    const get = vi.fn().mockResolvedValue(document([old]));
    const edit = vi
      .fn()
      .mockResolvedValue({ok: true, value: {id: 'timers', revision: 2}});
    const api = mockLlpApi({settings: {get, edit}});
    await saveNewTimer(api, {id, name: '타이머 1', ...configuration});
    expect(edit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        value: {
          ...document().value,
          timers: [old, {id, name: '타이머 1', ...configuration}],
        },
      }),
    );
    edit.mockClear();
    get.mockResolvedValue(
      document([{id, name: 'Renamed', ...configuration, future: true}]),
    );
    await expect(
      saveNewTimer(api, {id, name: '타이머 1', ...configuration}),
    ).resolves.toMatchObject({ok: true});
    expect(edit).not.toHaveBeenCalled();
    const other =
      configuration.kind === 'clock'
        ? {kind: 'elapsed', start: 0}
        : {kind: 'clock'};
    get.mockResolvedValue(document([{id, name: 'Occupied', ...other}]));
    await expect(
      saveNewTimer(api, {id, name: '타이머 1', ...configuration}),
    ).rejects.toThrow('already in use');
  },
);

it('refuses invalid new configurations before reading or writing', async () => {
  const get = vi.fn();
  const edit = vi.fn();
  const api = mockLlpApi({settings: {get, edit}});
  for (const configuration of [
    {kind: 'elapsed', start: -1},
    {kind: 'elapsed', start: 0.5},
    {kind: 'countdownTo', date: '2027-02-29', time: '12:00', overrun: true},
    {kind: 'countdownTo', date: '2028-02-29', time: '24:00', overrun: true},
  ] satisfies readonly TimerConfiguration[]) {
    await expect(
      saveNewTimer(api, {id, name: '타이머 1', ...configuration}),
    ).rejects.toThrow('Invalid timer');
  }
  await expect(saveNewTimer(api, {...fields, name: '   '})).rejects.toThrow(
    'Invalid timer name',
  );
  expect(get).not.toHaveBeenCalled();
  expect(edit).not.toHaveBeenCalled();
});

it('holds close through a deferred read and retries on the newest document', async () => {
  const reading = deferred<ReturnType<typeof document>>();
  const get = vi
    .fn()
    .mockReturnValueOnce(reading.promise)
    .mockResolvedValue(document([], 'editable', 2));
  const edit = vi
    .fn()
    .mockResolvedValueOnce({
      ok: false,
      error: {reason: 'stale', message: 'Fixture revision'},
    })
    .mockResolvedValue({ok: true, value: {id: 'timers', revision: 3}});
  const api = mockLlpApi({settings: {get, edit}});
  const saving = saveNewTimer(api, fields);
  let closed = false;
  const closing = pendingWritesOf(api)
    .flush()
    .then(ok => {
      closed = true;
      return ok;
    });
  await Promise.resolve();
  expect(closed).toBe(false);
  reading.resolve(document());
  await saving;
  expect(await closing).toBe(true);
  expect(edit).toHaveBeenLastCalledWith(
    expect.objectContaining({baseRevision: 2}),
  );
});

it('accepts an applied disk warning without retrying', async () => {
  const edit = vi.fn().mockResolvedValue({
    ok: false,
    error: {
      reason: 'write-failed',
      message: 'Fixture disk',
      applied: {id: 'timers', revision: 2},
      unchangedFiles: ['timers.json'],
    },
  });
  const api = mockLlpApi({settings: {get: async () => document(), edit}});
  await expect(saveNewTimer(api, fields)).resolves.toMatchObject({
    ok: false,
    error: {reason: 'write-failed'},
  });
  expect(edit).toHaveBeenCalledOnce();
  expect(await pendingWritesOf(api).flush()).toBe(true);
});

it('recognizes an identical applied definition and refuses an occupied ID', async () => {
  const edit = vi.fn();
  const get = vi
    .fn()
    .mockResolvedValue(
      document([{...fields, kind: 'countdown', name: '타이머 1'}]),
    );
  const api = mockLlpApi({settings: {get, edit}});
  await expect(saveNewTimer(api, fields)).resolves.toMatchObject({
    ok: true,
  });
  expect(edit).not.toHaveBeenCalled();
  get.mockResolvedValue(document([{id, name: 'Existing', kind: 'clock'}]));
  await expect(saveNewTimer(api, fields)).rejects.toThrow('already in use');
});

it('refuses read-only, full and invalid writes', async () => {
  const edit = vi.fn();
  const get = vi.fn().mockResolvedValue(document([], 'readOnly'));
  const api = mockLlpApi({settings: {get, edit}});
  await expect(saveNewTimer(api, fields)).rejects.toThrow('cannot be edited');
  get.mockResolvedValue(
    document(
      Array.from({length: MAX_TIMER_DEFINITIONS}, (_, n) => ({
        id: `00000000-0000-4000-8000-${String(n + 10).padStart(12, '0')}`,
        name: 'Fixture',
        kind: 'clock',
      })),
    ),
  );
  await expect(saveNewTimer(api, fields)).rejects.toThrow('full');
  for (const duration of [0, -1, 0.5, NaN, Infinity, MAX_TIMER_SECONDS + 1]) {
    await expect(saveNewTimer(api, {...fields, duration})).rejects.toThrow(
      'Invalid timer',
    );
  }
  expect(edit).not.toHaveBeenCalled();
});

it('changes only zero behavior and refuses a timer without a countdown', async () => {
  const countdown = {...fields, overrun: true, future: 'kept'};
  const clock = {
    id: createTimerId('00000000-0000-4000-8000-000000000002'),
    kind: 'clock',
    name: '시계',
  };
  const current = document([countdown, clock]);
  const edit = vi.fn().mockResolvedValue({ok: true, value: {id, revision: 2}});
  const api = mockLlpApi({settings: {get: async () => current, edit}});

  await saveTimerOverrun(api, {id, overrun: false});
  expect(edit).toHaveBeenCalledExactlyOnceWith({
    type: 'settings.update',
    name: 'timers',
    baseRevision: current.revision,
    value: {...current.value, timers: [{...countdown, overrun: false}, clock]},
  });
  await expect(
    saveTimerOverrun(api, {id: clock.id, overrun: false}),
  ).rejects.toThrow('Only countdowns');
  expect(edit).toHaveBeenCalledOnce();
});

describe('timer deletion', () => {
  const edit = {
    type: 'timer.delete',
    name: 'timers',
    timerId: createTimerId('00000000-0000-4000-8000-000000000001'),
  } as const;
  it.each([true, false])(
    'holds close through deletion and reports applied=%s',
    async applied => {
      const response = deferred<EditResult>();
      const send = vi.fn().mockReturnValue(response.promise);
      const api = mockLlpApi({settings: {edit: send}});
      const saving = deleteTimer(api, edit);
      let closed = false;
      const closing = pendingWritesOf(api)
        .flush()
        .then(ok => {
          closed = true;
          return ok;
        });
      await Promise.resolve();
      expect(closed).toBe(false);
      response.resolve(
        applied
          ? {
              ok: false,
              error: {
                reason: 'write-failed',
                message: 'Fixture disk',
                applied: {id: edit.timerId, revision: 2},
                unchangedFiles: ['timers.json'],
              },
            }
          : {
              ok: false,
              error: {reason: 'read-only', message: 'Fixture access'},
            },
      );
      await saving;
      expect(await closing).toBe(applied);
      await expect(deleteTimer(api, edit)).rejects.toThrow(
        'stopped for closing',
      );
      expect(send).toHaveBeenCalledExactlyOnceWith(edit);
    },
  );
});

describe('timer renaming', () => {
  const edit = {
    type: 'timer.rename',
    name: 'timers',
    timerId: createTimerId('00000000-0000-4000-8000-000000000001'),
    timerName: '설교',
  } as const;
  it('holds close until a rename reaches main and refuses a later write after close', async () => {
    const result = deferred<EditResult>();
    const send = vi.fn().mockReturnValue(result.promise);
    const api = mockLlpApi({settings: {edit: send}});
    const saving = renameTimer(api, edit);
    let closed = false;
    const closing = pendingWritesOf(api)
      .flush()
      .then(ok => {
        closed = true;
        return ok;
      });
    await Promise.resolve();
    expect(closed).toBe(false);
    result.resolve({
      ok: false,
      error: {
        reason: 'write-failed',
        message: 'Fixture disk',
        applied: {id: edit.timerId, revision: 2},
        unchangedFiles: ['timers.json'],
      },
    });
    await expect(saving).resolves.toMatchObject({
      error: {reason: 'write-failed'},
    });
    expect(await closing).toBe(true);
    await expect(renameTimer(api, edit)).rejects.toThrow('stopped for closing');
    expect(send).toHaveBeenCalledExactlyOnceWith(edit);
  });
});
