import {expect, it, vi} from 'vitest';
import {
  applyStudioSettings,
  probeStudioAccount,
  readStudioSettings,
  type StudioPage,
} from '@main/youtube/studioChat';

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
  studio.act.mockImplementation(async action => ({
    state:
      action === 'read' || action === 'readReplay'
        ? 'on'
        : action === 'readComments'
          ? 'paused'
          : 'done',
    document: 1,
  }));
  expect(
    await readStudioSettings(studio, new AbortController().signal, {}),
  ).toEqual({
    chat: {status: 'on'},
    comments: {status: 'paused'},
    replay: {status: 'on'},
  });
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
  studio.act.mockResolvedValue({state: 'signed-out', document: 1});
  expect(
    await readStudioSettings(studio, new AbortController().signal, {}),
  ).toEqual({
    chat: {status: 'signed-out'},
    comments: {status: 'signed-out'},
    replay: {status: 'signed-out'},
  });
  expect(studio.act.mock.calls.map(([action]) => action)).toEqual(['ready']);
});

function applyDialogSettings(
  studio: StudioPage,
  signal: AbortSignal,
  settings: {comments: boolean; timeout?: number},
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
  studio.act.mockImplementation(async (action, _signal, prior) => ({
    state:
      action === 'read' ? 'off' : action === 'readComments' ? 'on' : 'done',
    document: prior === undefined ? 1 : 2,
  }));
  expect(
    await applyDialogSettings(studio, new AbortController().signal, {
      comments: true,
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
    const timing = vi.fn<(step: string, elapsed: number) => void>();
    try {
      expect(
        await applyStudioSettings(studio, new AbortController().signal, {
          comments: false,
          unlistReplay: true,
          timing,
        }),
      ).toEqual({
        chat: {status: 'off'},
        comments: {status: 'off'},
        replay: {status: 'on'},
      });
      expect(Object.fromEntries(timing.mock.calls)).toMatchObject({
        navigate: 1000,
        readReplay: 3900,
        dialog: 100,
        disableComments: 100,
        disable: 100,
        save: 100,
        dialogToast: 3000,
        'readBack.readComments': 100,
        'readBack.read': 100,
      });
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
  studio.act.mockResolvedValue({state: 'signed-out', document: 1});
  expect(
    await applyStudioSettings(studio, new AbortController().signal, {
      comments: true,
      unlistReplay: false,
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
  expect(await probeStudioAccount(studio, new AbortController().signal)).toBe(
    false,
  );
});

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
    const autoSave = 'autoSave' in fixture;
    const studio = page();
    let document = 1;
    studio.reload.mockImplementation(async () => {
      document += 1;
    });
    const detail = 'replay row present; controls 0';
    studio.act.mockImplementation(async (action, _signal, prior) => ({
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
    }));
    const result = await applyStudioSettings(
      studio,
      new AbortController().signal,
      {
        comments: true,
        unlistReplay: desired,
        timeout: 30,
      },
    );
    expect(result.chat).toEqual({status: 'off'});
    expect(result.comments).toEqual({status: 'on'});
    expect(result.replay).toEqual(
      status === 'failed'
        ? {status, step: before === 'waiting' ? 'replay' : 'verify', detail}
        : {status},
    );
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
