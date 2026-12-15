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
  {dialogToast: true, replayToast: 'Replay changed'},
  {dialogToast: false, replayToast: undefined},
])(
  'verifies dialog rows before changing replay (dialog toast $dialogToast, replay toast $replayToast)',
  async ({dialogToast, replayToast}) => {
    using clock = vi.spyOn(performance, 'now');
    using deadline = vi.spyOn(AbortSignal, 'timeout');
    let milliseconds = 0;
    clock.mockImplementation(() => milliseconds);
    const studio = page();
    const timeline = new StudioTimeline();
    const events: string[] = [];
    let document = 1;
    let editOpen = false;
    let dialogSaved = false;
    let replayChanged = false;
    let clickedAt = 0;
    const {signal} = new AbortController();

    studio.reload.mockImplementation(async () => {
      if (replayChanged) {
        expect(milliseconds - clickedAt).toBeGreaterThanOrEqual(5000);
      }
      events.push('reload');
      document += 1;
      editOpen = false;
    });
    studio.act.mockImplementation(async (action, _, prior) => {
      events.push(action);
      if (prior !== undefined) expect(document).toBe(prior + 1);
      if (action === 'open') editOpen = true;
      if (action === 'closeDialog') editOpen = false;
      if (action === 'save') {
        dialogSaved = true;
        editOpen = false;
      }
      if (action === 'enableReplay') {
        expect(editOpen).toBe(false);
        expect(result.mock.calls.map(([row]) => row)).toEqual([
          'studioChat',
          'studioComments',
        ]);
        clickedAt = milliseconds;
        replayChanged = true;
      }
      if (action === 'replayToast') {
        milliseconds += replayToast ? 1200 : 8000;
        if (!replayToast) throw new Error('Replay toast timed out');
        vi.mocked(delay).mockImplementationOnce(async (ms, value) => {
          expect(ms).toBe(3800);
          expect(studio.reload).toHaveBeenCalledTimes(0);
          milliseconds += Number(ms);
          return value;
        });
        return {state: 'done', document, detail: replayToast};
      }
      return {
        document,
        state:
          action === 'readReplay'
            ? replayChanged
              ? 'on'
              : 'off'
            : action === 'saveReplay'
              ? 'on'
              : action === 'saved' && !dialogToast
                ? 'waiting'
                : action === 'read' || action === 'readComments'
                  ? dialogSaved && (dialogToast || document > 1)
                    ? 'off'
                    : 'on'
                  : 'done',
      };
    });
    const result = vi.fn<StudioResult>((...[row]) => {
      events.push(row);
    });

    expect(
      await applyStudioSettings(studio, signal, {
        comments: false,
        unlistReplay: true,
        timeout: 30,
        timeline,
        result,
      }),
    ).toEqual({
      chat: {status: 'off'},
      comments: {status: 'off'},
      replay: {status: 'on'},
    });
    expect(result.mock.calls).toEqual([
      ['studioChat', {status: 'off'}],
      ['studioComments', {status: 'off'}],
      ['studioReplay', {status: 'on'}],
    ]);
    expect(
      events.slice(events.indexOf('save'), events.indexOf('enableReplay')),
    ).toEqual([
      'save',
      'saved',
      ...(dialogToast ? [] : ['reload', 'ready']),
      'open',
      'dialog',
      'customize',
      'read',
      'studioChat',
      'details',
      'readComments',
      'closeComments',
      'studioComments',
      'closeDialog',
    ]);
    expect(events.slice(events.indexOf('enableReplay'))).toEqual([
      'enableReplay',
      'saveReplay',
      'replayToast',
      'reload',
      'ready',
      'readReplay',
      'studioReplay',
    ]);
    expect(studio.reload).toHaveBeenCalledTimes(dialogToast ? 1 : 2);
    expect(deadline).toHaveBeenCalledWith(8000);
    expect(timeline.snapshot().steps.map(([step]) => step)).toEqual(
      expect.arrayContaining([
        'dialogToast',
        'readBack.dialog',
        'replayToast',
        replayToast
          ? 'replay toast: seen: Replay changed'
          : 'replay toast: not seen',
        'readBack.readReplay',
      ]),
    );
  },
);

it('keeps verified dialog rows when the reload after changing replay fails', async () => {
  using clock = vi.spyOn(performance, 'now');
  let milliseconds = 0;
  clock.mockImplementation(() => milliseconds);
  const studio = page();
  studio.reload.mockRejectedValue(new Error('Reload failed'));
  studio.act.mockImplementation(async action => {
    if (action === 'replayToast') milliseconds = 8000;
    return {
      document: 1,
      state:
        action === 'readReplay' ||
        action === 'read' ||
        action === 'readComments'
          ? 'off'
          : 'done',
    };
  });
  expect(
    await applyStudioSettings(studio, new AbortController().signal, {
      comments: false,
      unlistReplay: true,
    }),
  ).toEqual({
    chat: {status: 'off'},
    comments: {status: 'off'},
    replay: {status: 'failed', step: 'reload', detail: undefined},
  });
  expect(studio.reload).toHaveBeenCalledOnce();
  expect(
    studio.act.mock.calls.filter(([action]) => action === 'readReplay'),
  ).toHaveLength(1);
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
  async ({before, desired, after, action: change, status}) => {
    using clock = vi.spyOn(performance, 'now');
    let milliseconds = 0;
    clock.mockImplementation(() => milliseconds);
    const studio = page();
    let document = 1;
    studio.reload.mockImplementation(async () => {
      document += 1;
    });
    const detail = 'replay row present; controls 0';
    studio.act.mockImplementation(async (action, _signal, prior) => {
      if (action === 'replayToast') milliseconds = 8000;
      return {
        state:
          action === 'readReplay'
            ? prior === undefined
              ? before
              : after
            : action === 'read'
              ? 'off'
              : action === 'readComments' || action === 'saveReplay'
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
      expect(actions.indexOf(change)).toBeLessThan(
        actions.indexOf('replayToast'),
      );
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
        expect(studio.reload).not.toHaveBeenCalled();
        expect(settled.mock.invocationCallOrder[replayIndex]).toBeLessThan(
          studio.act.mock.invocationCallOrder[actions.indexOf('open')] ?? 0,
        );
      }
    }
  },
);
