import {expect, it, vi} from 'vitest';
import {setTimeout as delay} from 'node:timers/promises';
import {
  applyStudioSettings,
  probeStudioAccount,
  readStudioSettings,
  type StudioPage,
  type StudioResult,
} from '@main/youtube/studioChat';
import {StudioTimeline} from '@main/youtube/studioTimeline';

vi.mock('node:timers/promises', {spy: true});

function page() {
  let chat: 'on' | 'off' = 'on';
  const act = vi.fn<StudioPage['act']>(
    async (action, _signal, previousDocument) => {
      if (action === 'disable') chat = 'off';
      return {
        state: action === 'read' ? chat : 'done',
        document: previousDocument === undefined ? 1 : 2,
      };
    },
  );
  return {
    act,
    navigate: vi.fn<StudioPage['navigate']>().mockResolvedValue(undefined),
    reload: vi.fn<StudioPage['reload']>().mockResolvedValue(undefined),
  };
}

it('reads chat, paused comments and replay in one Studio pass without saving', async () => {
  const studio = page();
  const result = vi.fn<StudioResult>();
  studio.act.mockImplementation(async action => {
    if (action === 'open') {
      expect(result.mock.calls).toEqual([['studioReplay', {status: 'on'}]]);
    } else if (action === 'closeComments') {
      expect(result.mock.lastCall).toEqual([
        'studioComments',
        {status: 'paused'},
      ]);
    }
    return {
      state:
        action === 'read' || action === 'readReplay'
          ? 'on'
          : action === 'readComments'
            ? 'paused'
            : 'done',
      document: 1,
    };
  });
  expect(
    await readStudioSettings(studio, new AbortController().signal, {result}),
  ).toEqual({
    chat: {status: 'on'},
    comments: {status: 'paused'},
    replay: {status: 'on'},
  });
  expect(result.mock.calls).toEqual([
    ['studioReplay', {status: 'on'}],
    ['studioComments', {status: 'paused'}],
    ['studioChat', {status: 'on'}],
  ]);
  expect(studio.navigate).toHaveBeenCalledOnce();
  expect(studio.reload).not.toHaveBeenCalled();
  expect(studio.act.mock.calls.map(([action]) => action)).toEqual([
    'ready',
    'readReplay',
    'open',
    'dialog',
    'details',
    'readComments',
    'closeComments',
    'customize',
    'read',
  ]);
});

it('reports a Studio sign-out without opening the edit dialog', async () => {
  const studio = page();
  const result = vi.fn<StudioResult>();
  studio.act.mockResolvedValue({state: 'signed-out', document: 1});
  expect(
    await readStudioSettings(studio, new AbortController().signal, {result}),
  ).toEqual({
    chat: {status: 'signed-out'},
    comments: {status: 'signed-out'},
    replay: {status: 'signed-out'},
  });
  expect(result.mock.calls).toEqual([
    ['studioChat', {status: 'signed-out'}],
    ['studioComments', {status: 'signed-out'}],
    ['studioReplay', {status: 'signed-out'}],
  ]);
  expect(studio.act.mock.calls.map(([action]) => action)).toEqual(['ready']);
});

it('keeps read-only row results when Studio signs out before the last read', async () => {
  const studio = page();
  const result = vi.fn<StudioResult>();
  studio.act.mockImplementation(async action => ({
    state:
      action === 'readReplay'
        ? 'on'
        : action === 'readComments'
          ? 'paused'
          : action === 'read'
            ? 'signed-out'
            : 'done',
    document: 1,
  }));
  expect(
    await readStudioSettings(studio, new AbortController().signal, {result}),
  ).toEqual({
    replay: {status: 'on'},
    comments: {status: 'paused'},
    chat: {status: 'signed-out'},
  });
  expect(result.mock.calls).toEqual([
    ['studioReplay', {status: 'on'}],
    ['studioComments', {status: 'paused'}],
    ['studioChat', {status: 'signed-out'}],
  ]);
});

function applyDialogSettings(
  studio: StudioPage,
  signal: AbortSignal,
  settings: {comments: boolean; timeout?: number; result?: StudioResult},
) {
  return applyStudioSettings(
    {
      ...studio,
      act: (action, signal, previousDocument) =>
        action === 'readReplay'
          ? Promise.resolve({state: 'off', document: 1})
          : studio.act(action, signal, previousDocument),
    },
    signal,
    {...settings, unlistReplay: false},
  );
}

it.each([true, false])(
  'sets comments to %s and turns chat off with one save before verifying both',
  async comments => {
    const studio = page();
    const expected = comments ? 'on' : 'off';
    const initial = comments ? 'off' : 'on';
    let commentsValue: 'on' | 'off' = initial;
    const simulate = studio.act.getMockImplementation();
    if (!simulate) throw new Error('Missing Studio fixture');
    studio.act.mockImplementation(async (action, signal, previousDocument) => {
      if (action === (comments ? 'enableComments' : 'disableComments')) {
        commentsValue = expected;
      }
      return action === 'readComments'
        ? {state: commentsValue, document: 1}
        : simulate(action, signal, previousDocument);
    });
    expect(
      await applyDialogSettings(studio, new AbortController().signal, {
        comments,
      }),
    ).toEqual({
      chat: {status: 'off'},
      comments: {status: expected},
      replay: {status: 'off'},
    });
    const actions = studio.act.mock.calls.map(([action, , document]) => [
      action,
      document,
    ]);
    expect(actions).toEqual([
      ['ready', undefined],
      ['open', undefined],
      ['dialog', undefined],
      ['details', undefined],
      ['readComments', undefined],
      [comments ? 'enableComments' : 'disableComments', undefined],
      ['customize', undefined],
      ['read', undefined],
      ['disable', undefined],
      ['save', undefined],
      ['saved', undefined],
      ['open', undefined],
      ['dialog', undefined],
      ['customize', undefined],
      ['read', undefined],
      ['details', undefined],
      ['readComments', undefined],
      ['closeComments', undefined],
    ]);
    expect(studio.navigate).toHaveBeenCalledOnce();
    expect(studio.reload).not.toHaveBeenCalled();
    const saved =
      studio.act.mock.invocationCallOrder[
        actions.findIndex(([action]) => action === 'saved')
      ] ?? Infinity;
    const readBack =
      studio.act.mock.invocationCallOrder[
        actions.findLastIndex(([action]) => action === 'readComments')
      ] ?? 0;
    expect(saved).toBeLessThan(readBack);
  },
);

it.each([1, 2])(
  'does not confirm chat off after a failed read-back in document %s',
  async document => {
    const studio = page();
    studio.act.mockImplementation(async (action, _signal, prior) => ({
      state:
        action === 'saved'
          ? 'waiting'
          : action === 'read' || action === 'readComments'
            ? 'on'
            : 'done',
      document: prior === undefined ? 1 : document,
    }));
    expect(
      (
        await applyDialogSettings(studio, new AbortController().signal, {
          comments: true,
          timeout: 30,
        })
      ).chat,
    ).toEqual({status: 'failed', step: document === 1 ? 'reload' : 'verify'});
  },
);

it('verifies unchanged chat and comments without writing to Studio', async () => {
  const studio = page();
  const result = vi.fn<StudioResult>();
  studio.act.mockImplementation(async (action, _signal, prior) => ({
    state:
      action === 'read' ? 'off' : action === 'readComments' ? 'on' : 'done',
    document: prior === undefined ? 1 : 2,
  }));
  expect(
    await applyDialogSettings(studio, new AbortController().signal, {
      comments: true,
      result,
    }),
  ).toEqual({
    chat: {status: 'off'},
    comments: {status: 'on'},
    replay: {status: 'off'},
  });
  const actions = studio.act.mock.calls.map(([action]) => action);
  expect(actions).toEqual([
    'ready',
    'open',
    'dialog',
    'details',
    'readComments',
    'closeComments',
    'customize',
    'read',
  ]);
  expect(studio.reload).not.toHaveBeenCalled();
  expect(result.mock.calls).toEqual([
    ['studioReplay', {status: 'off'}],
    ['studioComments', {status: 'on'}],
    ['studioChat', {status: 'off'}],
  ]);
  expect(result.mock.invocationCallOrder[1]).toBeLessThan(
    studio.act.mock.invocationCallOrder.at(-1) ?? 0,
  );
});

it('waits for API setup before navigating to the control room', async () => {
  const studio = page();
  const apiSetup = Promise.withResolvers<undefined>();
  const waitForApiSetup = vi.fn(() => apiSetup.promise);
  const run = applyStudioSettings(studio, new AbortController().signal, {
    comments: true,
    unlistReplay: false,
    waitForApiSetup,
    timeout: 30,
  });
  try {
    expect(waitForApiSetup).toHaveBeenCalledOnce();
    expect(studio.navigate).not.toHaveBeenCalled();
  } finally {
    apiSetup.resolve(undefined);
  }
  await run;
  expect(studio.navigate).toHaveBeenCalledOnce();
});

it.each([false, true])(
  'records late replay and toast timings when replay changes: %s',
  async replayChanged => {
    const studio = page();
    let milliseconds = 0;
    let dialogSaved = false;
    const clock = vi
      .spyOn(performance, 'now')
      .mockImplementation(() => milliseconds);
    studio.navigate.mockImplementation(async () => {
      milliseconds += 1000;
    });
    studio.act.mockImplementation(async action => {
      milliseconds +=
        action === 'readReplay' ? 3900 : action === 'saved' ? 3000 : 100;
      if (action === 'save') dialogSaved = true;
      const state =
        action === 'read' || action === 'readComments'
          ? dialogSaved
            ? 'off'
            : 'on'
          : action === 'readReplay'
            ? replayChanged
              ? 'off'
              : 'on'
            : action === 'verifyReplay'
              ? 'on'
              : 'done';
      return {state, document: 1};
    });
    const timeline = new StudioTimeline();
    const result = vi.fn<StudioResult>();
    try {
      expect(
        await applyStudioSettings(studio, new AbortController().signal, {
          comments: false,
          unlistReplay: true,
          timeline,
          result,
        }),
      ).toEqual({
        chat: {status: 'off'},
        comments: {status: 'off'},
        replay: {status: 'on'},
      });
      expect(Object.fromEntries(timeline.snapshot().steps)).toMatchObject({
        navigate: [0, 1000],
        ready: [1000, 100],
        readReplay: [1100, 3900],
        dialog: [expect.any(Number), 100],
        disableComments: [expect.any(Number), 100],
        disable: [expect.any(Number), 100],
        save: [expect.any(Number), 100],
        dialogToast: [expect.any(Number), 3000],
        'readBack.readComments': [expect.any(Number), 100],
        'readBack.read': [expect.any(Number), 100],
      });
      const replayResult = ['studioReplay', {status: 'on'}];
      const dialogResults = [
        ['studioChat', {status: 'off'}],
        ['studioComments', {status: 'off'}],
      ];
      expect(result.mock.calls).toEqual(
        replayChanged
          ? [...dialogResults, replayResult]
          : [replayResult, ...dialogResults],
      );
      const actions = studio.act.mock.calls.map(([action]) => action);
      const actionOrder = (index: number) => {
        const order = studio.act.mock.invocationCallOrder[index];
        if (order === undefined) throw new Error('Missing Studio action');
        return order;
      };
      const [replay, chat, comments] = [
        'studioReplay',
        'studioChat',
        'studioComments',
      ].map(
        setting =>
          result.mock.invocationCallOrder[
            result.mock.calls.findIndex(([row]) => row === setting)
          ],
      );
      if (replayChanged) {
        expect(replay).toBeGreaterThan(
          actionOrder(actions.indexOf('verifyReplay')),
        );
      } else {
        expect(replay).toBeGreaterThan(
          actionOrder(actions.indexOf('readReplay')),
        );
        expect(replay).toBeLessThan(actionOrder(actions.indexOf('open')));
      }
      expect(chat).toBeGreaterThan(actionOrder(actions.lastIndexOf('read')));
      expect(chat).toBeLessThan(
        actionOrder(actions.lastIndexOf('readComments')),
      );
      expect(comments).toBeGreaterThan(
        actionOrder(actions.lastIndexOf('closeComments')),
      );
      expect(milliseconds).toBeLessThan(15_000);
      expect(studio.reload).not.toHaveBeenCalled();
      expect(
        studio.act.mock.calls.filter(([action]) => action === 'readReplay'),
      ).toHaveLength(1);
      expect(
        studio.act.mock.calls.filter(([action]) => action === 'verifyReplay'),
      ).toHaveLength(replayChanged ? 1 : 0);
      expect(
        studio.act.mock.calls.filter(([action]) => action === 'save'),
      ).toHaveLength(1);
    } finally {
      clock.mockRestore();
    }
  },
);

it('reports the step that times out with what the page showed, and leaves the following steps untouched', async () => {
  const studio = page();
  const detail = 'page broadcast complete 1920x1080; 수정 0';
  studio.act.mockImplementation(async action => ({
    state: action === 'ready' || action === 'describe' ? 'done' : 'waiting',
    document: 1,
    ...(action === 'describe' ? {detail} : {}),
  }));
  expect(
    (
      await applyDialogSettings(studio, new AbortController().signal, {
        comments: true,
        timeout: 30,
      })
    ).chat,
  ).toStrictEqual({status: 'failed', step: 'edit', detail});
  expect(studio.reload).not.toHaveBeenCalled();
  const actions = studio.act.mock.calls.map(([action]) => action);
  expect(actions.at(-1)).toBe('describe');
  expect(
    actions
      .slice(0, -1)
      .every(action => action === 'ready' || action === 'open'),
  ).toBe(true);
});

it('still reports the failed step when the page cannot be described', async () => {
  const studio = page();
  studio.act.mockImplementation(async action => {
    if (action === 'describe') throw new Error('Studio page is unavailable');
    return {state: action === 'ready' ? 'done' : 'waiting', document: 1};
  });
  expect(
    (
      await applyDialogSettings(studio, new AbortController().signal, {
        comments: true,
        timeout: 30,
      })
    ).chat,
  ).toStrictEqual({status: 'failed', step: 'edit', detail: undefined});
});

it('reports a signed-out page without clicking anything', async () => {
  const studio = page();
  const result = vi.fn<StudioResult>();
  studio.act.mockResolvedValue({state: 'signed-out', document: 1});
  expect(
    await applyStudioSettings(studio, new AbortController().signal, {
      comments: true,
      unlistReplay: false,
      result,
    }),
  ).toEqual({
    chat: {status: 'signed-out'},
    comments: {status: 'signed-out'},
    replay: {status: 'signed-out'},
  });
  expect(studio.act).toHaveBeenCalledExactlyOnceWith(
    'ready',
    expect.any(AbortSignal),
    undefined,
  );
  expect(studio.reload).not.toHaveBeenCalled();
  expect(result.mock.calls).toEqual([
    ['studioChat', {status: 'signed-out'}],
    ['studioComments', {status: 'signed-out'}],
    ['studioReplay', {status: 'signed-out'}],
  ]);
  expect(await probeStudioAccount(studio, new AbortController().signal)).toBe(
    false,
  );
});

it.each(['signed-out', 'on'] as const)(
  'preserves verified rows when the comments read-back returns %s',
  async state => {
    const studio = page();
    let saved = false;
    studio.act.mockImplementation(async action => {
      if (action === 'save') saved = true;
      return {
        state:
          action === 'readReplay' || action === 'read'
            ? 'off'
            : action === 'readComments'
              ? saved
                ? state
                : 'on'
              : 'done',
        document: 1,
      };
    });
    const result = vi.fn<StudioResult>();
    const comments =
      state === 'signed-out'
        ? {status: 'signed-out'}
        : {status: 'failed', step: 'comments', detail: undefined};
    expect(
      await applyStudioSettings(studio, new AbortController().signal, {
        comments: false,
        unlistReplay: false,
        result,
      }),
    ).toEqual({chat: {status: 'off'}, comments, replay: {status: 'off'}});
    expect(result.mock.calls).toEqual([
      ['studioReplay', {status: 'off'}],
      ['studioChat', {status: 'off'}],
      ['studioComments', comments],
    ]);
  },
);

it('waits for the saved toast before reloading, and still reads back when it never shows', async () => {
  const studio = page();
  let toast = false;
  let saved = false;
  studio.act.mockImplementation(async (action, _signal, prior) => {
    if (action === 'save') saved = true;
    if (action === 'saved') {
      return {state: toast ? 'done' : 'waiting', document: 1};
    }
    return {
      state:
        action === 'read'
          ? prior !== undefined || (saved && toast)
            ? 'off'
            : 'on'
          : action === 'readComments'
            ? 'on'
            : 'done',
      document: prior === undefined ? 1 : 2,
    };
  });
  expect(
    (
      await applyDialogSettings(studio, new AbortController().signal, {
        comments: true,
        timeout: 30,
      })
    ).chat,
  ).toStrictEqual({status: 'off'});
  const calls = studio.act.mock.calls.map(([action]) => action);
  const reload = studio.reload.mock.invocationCallOrder[0] ?? 0;
  const lastSaved =
    studio.act.mock.invocationCallOrder[calls.lastIndexOf('saved')] ?? Infinity;
  expect(calls).toContain('saved');
  expect(lastSaved).toBeLessThan(reload);

  studio.act.mockClear();
  studio.reload.mockClear();
  toast = true;
  saved = false;
  expect(
    (
      await applyDialogSettings(studio, new AbortController().signal, {
        comments: true,
        timeout: 30,
      })
    ).chat,
  ).toStrictEqual({status: 'off'});
  expect(
    studio.act.mock.calls.filter(([action]) => action === 'saved'),
  ).toHaveLength(1);
  expect(studio.reload).not.toHaveBeenCalled();
});

it.each([
  {toast: true, replaySaveFails: false},
  {toast: false, replaySaveFails: false},
  {toast: true, replaySaveFails: true},
])(
  'shares one reload for dialog and replay read-back (toast: $toast, replay save fails: $replaySaveFails)',
  async ({toast, replaySaveFails}) => {
    using clock = vi.spyOn(performance, 'now');
    let milliseconds = 0;
    clock.mockImplementation(() => milliseconds);
    const replayGrace = Promise.withResolvers<undefined>();
    const waitingForGrace = Promise.withResolvers<undefined>();
    const studio = page();
    const timeline = new StudioTimeline();
    let document = 1;
    let dialogSaved = false;
    studio.reload.mockImplementation(async () => {
      document += 1;
    });
    studio.act.mockImplementation(async action => {
      if (action === 'saveReplay' && replaySaveFails) {
        throw new Error('Replay save check interrupted');
      }
      if (action === 'save') dialogSaved = true;
      if (action === 'saved') {
        milliseconds = 1200;
        if (toast && document === 1) {
          vi.mocked(delay).mockImplementationOnce(async (_, value) => {
            waitingForGrace.resolve(undefined);
            await replayGrace.promise;
            milliseconds = 5000;
            return value;
          });
        } else {
          milliseconds = 5000;
        }
      }
      const verified = dialogSaved && document === 2;
      return {
        document,
        state:
          action === 'readReplay'
            ? document === 1
              ? 'off'
              : 'on'
            : action === 'saveReplay'
              ? 'on'
              : action === 'saved' && !toast
                ? 'waiting'
                : action === 'read' || action === 'readComments'
                  ? verified
                    ? 'off'
                    : 'on'
                  : 'done',
      };
    });
    const result = vi.fn<StudioResult>();
    const {signal} = new AbortController();
    const run = applyStudioSettings(studio, signal, {
      comments: false,
      unlistReplay: true,
      timeout: 30,
      timeline,
      result,
    });
    if (toast) {
      try {
        await Promise.race([waitingForGrace.promise, run]);
        expect(studio.reload).not.toHaveBeenCalled();
        expect(delay).toHaveBeenLastCalledWith(3800, undefined, {
          signal,
        });
        expect(result).not.toHaveBeenCalled();
      } finally {
        replayGrace.resolve(undefined);
      }
    }
    expect(await run).toEqual({
      chat: {status: 'off'},
      comments: {status: 'off'},
      replay: {status: 'on'},
    });
    expect(studio.reload).toHaveBeenCalledOnce();
    const actions = studio.act.mock.calls.map(([action]) => action);
    const lastToastCheck = actions.lastIndexOf('saved');
    const orders = studio.act.mock.invocationCallOrder;
    const [reloadOrder] = studio.reload.mock.invocationCallOrder;
    expect(orders[lastToastCheck]).toBeLessThan(reloadOrder ?? 0);
    expect(reloadOrder).toBeLessThan(orders[lastToastCheck + 1] ?? 0);
    expect(actions.slice(lastToastCheck + 1)).toEqual([
      'ready',
      'open',
      'dialog',
      'customize',
      'read',
      'details',
      'readComments',
      'closeComments',
      'readReplay',
    ]);
    expect(
      studio.act.mock.calls
        .slice(lastToastCheck + 1)
        .every(([, , prior]) => prior === 1),
    ).toBe(true);
    expect(result.mock.invocationCallOrder[1]).toBeLessThan(orders.at(-1) ?? 0);
    expect(result.mock.calls).toEqual([
      ['studioChat', {status: 'off'}],
      ['studioComments', {status: 'off'}],
      ['studioReplay', {status: 'on'}],
    ]);
    expect(timeline.snapshot().steps.map(([step]) => step)).toEqual(
      expect.arrayContaining([
        'reload',
        'readBack.ready',
        'readBack.dialog',
        'readBack.readReplay',
      ]),
    );
  },
);

it('reports both dialog failures before reporting the persisted replay change', async () => {
  using clock = vi.spyOn(performance, 'now');
  let milliseconds = 0;
  clock.mockImplementation(() => milliseconds);
  const studio = page();
  const result = vi.fn<StudioResult>();
  const detail = 'page broadcast complete; Edit 0';
  studio.act.mockImplementation(async (action, _, prior) => {
    if (action === 'open') {
      milliseconds = 5000;
      throw new Error('Edit unavailable');
    }
    return {
      document: prior === undefined ? 1 : 2,
      state:
        action === 'readReplay' && prior === undefined
          ? 'off'
          : action === 'readReplay' || action === 'saveReplay'
            ? 'on'
            : 'done',
      ...(action === 'describe' ? {detail} : {}),
    };
  });
  const failed = {status: 'failed', step: 'edit', detail};
  expect(
    await applyStudioSettings(studio, new AbortController().signal, {
      comments: true,
      unlistReplay: true,
      result,
    }),
  ).toEqual({chat: failed, comments: failed, replay: {status: 'on'}});
  expect(result.mock.calls).toEqual([
    ['studioChat', failed],
    ['studioComments', failed],
    ['studioReplay', {status: 'on'}],
  ]);
});

it('reports a failed shared reload without retrying or reading replay from the old page', async () => {
  using clock = vi.spyOn(performance, 'now');
  let milliseconds = 0;
  clock.mockImplementation(() => milliseconds);
  const studio = page();
  studio.reload.mockRejectedValue(new Error('Reload failed'));
  studio.act.mockImplementation(async action => {
    if (action === 'saved') milliseconds = 5000;
    return {
      document: 1,
      state:
        action === 'saveReplay' ||
        action === 'read' ||
        action === 'readComments'
          ? 'on'
          : action === 'readReplay'
            ? 'off'
            : 'done',
    };
  });
  const failed = {status: 'failed', step: 'reload', detail: undefined};
  expect(
    await applyStudioSettings(studio, new AbortController().signal, {
      comments: false,
      unlistReplay: true,
    }),
  ).toEqual({chat: failed, comments: failed, replay: failed});
  expect(studio.reload).toHaveBeenCalledOnce();
  const actions = studio.act.mock.calls.map(([action]) => action);
  expect(actions.slice(actions.lastIndexOf('saved') + 1)).toEqual(['describe']);
});

it('keeps the confirmed chat result when comments do not match the requested setting after reload', async () => {
  const studio = page();
  const detail = 'page broadcast complete; comments on';
  studio.act.mockImplementation(async (action, _signal, previousDocument) => ({
    state:
      action === 'readComments' ? 'on' : action === 'read' ? 'off' : 'done',
    document: previousDocument === undefined ? 1 : 2,
    ...(action === 'describe' ? {detail} : {}),
  }));
  expect(
    await applyDialogSettings(studio, new AbortController().signal, {
      comments: false,
    }),
  ).toEqual({
    chat: {status: 'off'},
    comments: {status: 'failed', step: 'comments', detail},
    replay: {status: 'off'},
  });
});

it('still turns off chat when Studio does not expose the comments control', async () => {
  const studio = page();
  const simulate = studio.act.getMockImplementation();
  if (!simulate) throw new Error('Missing Studio fixture');
  studio.act.mockImplementation(async (action, signal, previousDocument) =>
    action === 'readComments'
      ? {state: 'waiting', document: 1}
      : simulate(action, signal, previousDocument),
  );
  expect(
    await applyDialogSettings(studio, new AbortController().signal, {
      comments: false,
      timeout: 30,
    }),
  ).toMatchObject({
    chat: {status: 'off'},
    comments: {status: 'failed', step: 'comments'},
  });
  expect(studio.act.mock.calls.map(([action]) => action)).toContain('save');
});

it.each([
  {
    before: 'off',
    desired: true,
    after: 'on',
    action: 'enableReplay',
    status: 'on',
  },
  {
    before: 'on',
    desired: false,
    after: 'off',
    action: 'disableReplay',
    status: 'off',
  },
  {
    before: 'off',
    desired: false,
    after: 'off',
    action: undefined,
    status: 'off',
  },
  {
    before: 'off',
    desired: true,
    after: 'off',
    action: 'enableReplay',
    status: 'failed',
    autoSave: true,
  },
  {
    before: 'waiting',
    desired: false,
    after: 'waiting',
    action: undefined,
    status: 'failed',
  },
] as const)(
  'applies replay $desired from $before and reports $status after reading $after',
  async ({before, desired, after, action: change, status, ...fixture}) => {
    using clock = vi.spyOn(performance, 'now');
    let milliseconds = 0;
    clock.mockImplementation(() => milliseconds);
    const autoSave = 'autoSave' in fixture;
    const studio = page();
    let document = 1;
    studio.reload.mockImplementation(async () => {
      document += 1;
    });
    const detail = 'replay row present; controls 0';
    studio.act.mockImplementation(async (action, _signal, prior) => {
      if (action === 'open') milliseconds = 5000;
      return {
        state:
          action === 'readReplay'
            ? prior === undefined
              ? before
              : after
            : action === 'verifyReplay'
              ? 'waiting'
              : action === 'read'
                ? 'off'
                : action === 'readComments' ||
                    (action === 'saveReplay' && autoSave)
                  ? 'on'
                  : 'done',
        document,
        ...(action === 'describeReplay' ? {detail} : {}),
      };
    });
    const settled = vi.fn<StudioResult>();
    const result = await applyStudioSettings(
      studio,
      new AbortController().signal,
      {
        comments: true,
        unlistReplay: desired,
        timeout: 30,
        result: settled,
      },
    );
    expect(result.chat).toEqual({status: 'off'});
    expect(result.comments).toEqual({status: 'on'});
    expect(result.replay).toEqual(
      status === 'failed'
        ? {status, step: before === 'waiting' ? 'replay' : 'verify', detail}
        : {status},
    );
    expect(settled.mock.calls).toHaveLength(3);
    const replayIndex = settled.mock.calls.findIndex(
      ([setting]) => setting === 'studioReplay',
    );
    expect(settled.mock.calls[replayIndex]).toEqual([
      'studioReplay',
      result.replay,
    ]);
    const actions = studio.act.mock.calls.map(([action]) => action);
    expect(
      actions.filter(
        action => action === 'enableReplay' || action === 'disableReplay',
      ),
    ).toEqual(change ? [change] : []);
    if (change) {
      expect(actions).toContain('saveReplay');
      if (autoSave) {
        expect(actions).not.toContain('saved');
        expect(actions).not.toContain('verifyReplay');
      } else {
        expect(actions.indexOf('saved')).toBeLessThan(
          actions.indexOf('verifyReplay'),
        );
      }
      expect(studio.reload).toHaveBeenCalledOnce();
      expect(studio.act).toHaveBeenCalledWith(
        'readReplay',
        expect.any(AbortSignal),
        1,
      );
      expect(settled.mock.invocationCallOrder[replayIndex]).toBeGreaterThan(
        studio.act.mock.invocationCallOrder[
          actions.lastIndexOf('readReplay')
        ] ?? Infinity,
      );
      expect(replayIndex).toBe(2);
    } else {
      expect(actions).not.toContain('saveReplay');
      if (status !== 'failed') {
        expect(actions.filter(action => action === 'readReplay')).toHaveLength(
          1,
        );
      }
    }
  },
);
