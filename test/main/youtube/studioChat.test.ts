import {expect, it, vi} from 'vitest';
import type {StudioNetworkEvent} from '@core/schema/youtube/studioProtocol';
import {
  applyStudioSettings,
  probeStudioAccount,
  readStudioSettings,
  type StudioPage,
  type StudioResult,
} from '@main/youtube/studioChat';
import {StudioTimeline} from '@main/youtube/studioTimeline';

vi.mock('node:timers/promises', async importOriginal => {
  const original =
    await importOriginal<typeof import('node:timers/promises')>();
  return {
    ...original,
    setTimeout: (
      ms: number,
      value: undefined,
      options: {signal: AbortSignal},
    ) =>
      vi.isFakeTimers()
        ? new Promise(resolve => setTimeout(resolve, ms))
        : original.setTimeout(ms, value, options),
  };
});

function page() {
  let chat: 'on' | 'off' = 'on';
  const act = vi.fn<StudioPage['act']>(
    async (action, _signal, {previousDocument} = {}) => {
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

function unchangedPage() {
  const studio = page();
  studio.act.mockImplementation(async action => ({
    state: action.startsWith('read') ? 'off' : 'done',
    document: 1,
  }));
  return studio;
}

function tab(
  studio: StudioPage,
  captureFailure?: () => Promise<string | undefined>,
) {
  return {
    page: studio,
    captureFailure,
    close: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  };
}

function applyDialogSettings(
  studio: StudioPage,
  signal: AbortSignal,
  settings: {comments: boolean; timeout?: number; result?: StudioResult},
) {
  return applyStudioSettings(
    {dialog: tab(studio), replay: tab(unchangedPage())},
    signal,
    {...settings, unlistReplay: false},
  );
}

function applyReplaySettings(
  studio: StudioPage,
  signal: AbortSignal,
  {
    captureFailure,
    ...options
  }: Parameters<typeof applyStudioSettings>[2] & {
    captureFailure?: () => Promise<string | undefined>;
  },
) {
  return applyStudioSettings(
    {dialog: tab(unchangedPage()), replay: tab(studio, captureFailure)},
    signal,
    options,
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
    studio.act.mockImplementation(async (action, signal, context) => {
      if (action === (comments ? 'enableComments' : 'disableComments')) {
        commentsValue = expected;
      }
      return action === 'readComments'
        ? {state: commentsValue, document: 1}
        : simulate(action, signal, context);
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
    const actions = studio.act.mock.calls.map(([action, , context]) => [
      action,
      context?.previousDocument,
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
    studio.act.mockImplementation(
      async (action, _signal, {previousDocument: prior} = {}) => ({
        state:
          action === 'saved'
            ? 'waiting'
            : action === 'read' || action === 'readComments'
              ? 'on'
              : 'done',
        document: prior === undefined ? 1 : document,
      }),
    );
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
  studio.act.mockImplementation(
    async (action, _signal, {previousDocument: prior} = {}) => ({
      state:
        action === 'read' ? 'off' : action === 'readComments' ? 'on' : 'done',
      document: prior === undefined ? 1 : 2,
    }),
  );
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
});

it('reports the dialog step that times out with what the page showed', async () => {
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
  expect(actions).toContain('describe');
  expect(actions).not.toContain('save');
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

it.each(['dialog', 'replay'] as const)(
  'stops the other tab and closes both when %s signs out',
  async signedOut => {
    const dialog = tab(page());
    const replay = tab(page());
    const sites = {dialog, replay};
    const blocked = Promise.withResolvers<AbortSignal>();
    const other = signedOut === 'dialog' ? 'replay' : 'dialog';
    const waiting = vi
      .spyOn(sites[other].page, 'act')
      .mockImplementation(async (_action, signal) => {
        blocked.resolve(signal);
        await waitForAbort(signal);
        return {state: 'done', document: 1};
      });
    const signedOutAct = vi
      .spyOn(sites[signedOut].page, 'act')
      .mockImplementation(async () => {
        await blocked.promise;
        return {state: 'signed-out', document: 1};
      });
    const {signal} = new AbortController();
    const result = vi.fn<StudioResult>();
    await expect(
      applyStudioSettings(sites, signal, {
        comments: true,
        unlistReplay: false,
        result,
      }),
    ).resolves.toEqual({
      chat: {status: 'signed-out'},
      comments: {status: 'signed-out'},
      replay: {status: 'signed-out'},
    });
    expect((await blocked.promise).aborted).toBe(true);
    expect(waiting).toHaveBeenCalledOnce();
    expect(signedOutAct).toHaveBeenCalledOnce();
    expect(result).toHaveBeenCalledTimes(3);
    expect(dialog.close).toHaveBeenCalledOnce();
    expect(replay.close).toHaveBeenCalledOnce();
    expect(await probeStudioAccount(sites[signedOut].page, signal)).toBe(false);
  },
);

function waitForAbort(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise(resolve => {
    signal.addEventListener('abort', () => resolve(), {once: true});
  });
}

it('aborts both tab operations and waits for both tabs to close', async () => {
  const abort = new AbortController();
  const dialog = page();
  const replay = page();
  const tabs = {dialog: tab(dialog), replay: tab(replay)};
  const closing = Promise.withResolvers<undefined>();
  const closeStarted = Promise.withResolvers<undefined>();
  tabs.replay.close.mockImplementation(async () => {
    closeStarted.resolve(undefined);
    await closing.promise;
  });
  const waiting = [dialog, replay].map(studio => {
    const started = Promise.withResolvers<AbortSignal>();
    studio.act.mockImplementation(async (_action, signal) => {
      started.resolve(signal);
      await waitForAbort(signal);
      return {state: 'done', document: 1};
    });
    return started.promise;
  });
  const result = vi.fn<StudioResult>();
  const finished = vi.fn();
  const run = applyStudioSettings(tabs, abort.signal, {
    comments: true,
    unlistReplay: false,
    result,
  }).finally(finished);
  const rejected = expect(run).rejects.toMatchObject({name: 'AbortError'});
  const signals = await Promise.all(waiting);
  abort.abort();
  try {
    await closeStarted.promise;
    expect(signals.every(signal => signal.aborted)).toBe(true);
    expect(finished).not.toHaveBeenCalled();
    expect(result).not.toHaveBeenCalled();
  } finally {
    closing.resolve(undefined);
  }
  await rejected;
  expect(tabs.dialog.close).toHaveBeenCalledOnce();
  expect(tabs.replay.close).toHaveBeenCalledOnce();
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
    const replay = {status: 'off'};
    expect(
      await applyDialogSettings(studio, new AbortController().signal, {
        comments: false,
        result,
      }),
    ).toEqual({chat: {status: 'off'}, comments, replay});
    expect(result.mock.calls).toEqual([
      ['studioReplay', replay],
      ['studioChat', {status: 'off'}],
      ['studioComments', comments],
    ]);
  },
);

it('waits for the saved toast before reloading, and still reads back when it never shows', async () => {
  const studio = page();
  let toast = false;
  let saved = false;
  studio.act.mockImplementation(
    async (action, _signal, {previousDocument: prior} = {}) => {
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
    },
  );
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
  expect(calls.slice(calls.indexOf('saved') + 1)).toEqual([
    'ready',
    'open',
    'dialog',
    'customize',
    'read',
    'details',
    'readComments',
    'closeComments',
  ]);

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

const SAVE_PATH = '/youtubei/v1/video_manager/metadata_update';

it.each(['on', 'off'] as const)(
  'reads replay %s after eight seconds while the dialog still waits for its toast',
  async verified => {
    vi.useFakeTimers();
    try {
      const dialog = page();
      const replay = page();
      const tabs = {dialog: tab(dialog), replay: tab(replay)};
      const timeline = new StudioTimeline();
      const result = vi.fn<StudioResult>();
      let saved = false;
      let document = 1;
      dialog.act.mockImplementation(async action => {
        if (action === 'saved') {
          saved = performance.now() >= 8500;
          return {state: saved ? 'done' : 'waiting', document: 1};
        }
        return {
          state:
            action === 'read' || action === 'readComments'
              ? saved
                ? 'off'
                : 'on'
              : 'done',
          document: 1,
        };
      });
      replay.act.mockImplementation(async action => ({
        state:
          action === 'readReplay'
            ? document === 1
              ? 'off'
              : verified
            : 'done',
        document,
      }));
      replay.reload.mockImplementation(async () => {
        document += 1;
      });

      const run = applyStudioSettings(tabs, new AbortController().signal, {
        comments: false,
        unlistReplay: true,
        result,
        timeline,
      });
      await vi.advanceTimersByTimeAsync(7999);
      expect(replay.reload).not.toHaveBeenCalled();
      expect(result).not.toHaveBeenCalled();
      expect(
        dialog.act.mock.calls.filter(([action]) => action === 'open'),
      ).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      const outcome =
        verified === 'on'
          ? {status: 'on'}
          : {status: 'failed', step: 'verify', detail: undefined};
      expect(result.mock.calls).toEqual([['studioReplay', outcome]]);
      expect(tabs.replay.close).toHaveBeenCalledOnce();
      expect(tabs.dialog.close).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(500);
      expect(await run).toEqual({
        chat: {status: 'off'},
        comments: {status: 'off'},
        replay: outcome,
      });
      expect(tabs.dialog.close).toHaveBeenCalledOnce();
      expect(replay.reload).toHaveBeenCalledOnce();
      expect(dialog.reload).not.toHaveBeenCalled();
      expect(replay.act.mock.calls.map(([action]) => action)).toEqual([
        'ready',
        'readReplay',
        'enableReplay',
        'saveReplay',
        'ready',
        'readReplay',
        ...(verified === 'off' ? ['describeReplay'] : []),
      ]);
      expect(timeline.snapshot().steps.map(([step]) => step)).toEqual(
        expect.arrayContaining([
          'dialog.dialogToast',
          'dialog.dialog save: toast',
          'dialog.readBack.open',
          'replay.readReplay',
          'replay.readBack.readReplay',
        ]),
      );
    } finally {
      vi.useRealTimers();
    }
  },
);

it('captures each failed row on the tab that owns it', async () => {
  const dialog = page();
  dialog.act.mockImplementation(async action => ({
    state: action === 'open' ? 'waiting' : 'done',
    document: 1,
  }));
  const replay = page();
  replay.act.mockImplementation(async action => ({
    state: action === 'readReplay' ? 'waiting' : 'done',
    document: 1,
  }));
  const dialogPicture = vi.fn().mockResolvedValue('dialog.jpg');
  const replayPicture = vi.fn().mockResolvedValue('replay.jpg');
  const tabs = {
    dialog: tab(dialog, dialogPicture),
    replay: tab(replay, replayPicture),
  };
  await expect(
    applyStudioSettings(tabs, new AbortController().signal, {
      comments: false,
      unlistReplay: false,
      timeout: 30,
    }),
  ).resolves.toMatchObject({
    chat: {status: 'failed', screenshot: 'dialog.jpg'},
    comments: {status: 'failed', screenshot: 'dialog.jpg'},
    replay: {status: 'failed', screenshot: 'replay.jpg'},
  });
  expect(dialogPicture).toHaveBeenCalledExactlyOnceWith(
    'edit',
    expect.any(AbortSignal),
  );
  expect(replayPicture).toHaveBeenCalledExactlyOnceWith(
    'replay',
    expect.any(AbortSignal),
  );
  expect(tabs.dialog.close).toHaveBeenCalledOnce();
  expect(tabs.replay.close).toHaveBeenCalledOnce();
});

function networkReplay(options: {
  request: 'finished' | 'failed' | 'pending' | 'missing';
  afterReload: ReadonlyArray<'on' | 'off'>;
}) {
  const studio = page();
  let receive: ((event: StudioNetworkEvent) => void) | undefined;
  const network = {
    disableNetwork: vi.fn(async () => {}),
    enableNetwork: vi.fn(async () => {
      receive?.({
        kind: 'start',
        requestId: 'before-click',
        method: 'POST',
        path: SAVE_PATH,
        timestamp: 0.9,
        wallTime: (performance.timeOrigin - 100) / 1000,
      });
    }),
    onNetworkEvent: vi.fn<NonNullable<StudioPage['network']>['onNetworkEvent']>(
      (listener, signal) => {
        receive = listener;
        signal.addEventListener(
          'abort',
          () => {
            receive = undefined;
          },
          {once: true},
        );
      },
    ),
  };
  let document = 1;
  let clicks = 0;
  studio.reload.mockImplementation(async () => {
    document += 1;
  });
  studio.act.mockImplementation(async action => {
    if (action === 'readReplay') {
      return {document, state: options.afterReload[document - 2] ?? 'off'};
    }
    if (action === 'read' || action === 'readComments') {
      return {document, state: 'off'};
    }
    if (action === 'enableReplay') {
      const clickedAt = performance.timeOrigin + performance.now();
      clicks += 1;
      if (clicks === 1) {
        const start = (
          request: {id: string; path: string; method?: string},
          after: number,
        ) => {
          setTimeout(
            () =>
              receive?.({
                kind: 'start',
                requestId: request.id,
                path: request.path,
                method: request.method ?? 'POST',
                timestamp: 1 + after / 1000,
                wallTime: (clickedAt + after) / 1000,
              }),
            after,
          );
        };
        const end = (requestId: string, after: number, finished = true) => {
          setTimeout(
            () =>
              receive?.({
                kind: 'end',
                requestId,
                timestamp: 1 + after / 1000,
                finished,
              }),
            after,
          );
        };
        end('before-click', 100);
        start({id: 'get', path: SAVE_PATH, method: 'GET'}, 100);
        end('get', 200);
        for (let after = 1000; after < 8000; after += 1000) {
          start(
            {
              id: `status-${after}`,
              path: '/youtubei/v1/video_manager/get_broadcast_status',
            },
            after,
          );
          end(`status-${after}`, after + 100);
        }
        if (options.request !== 'missing') {
          start({id: 'save', path: SAVE_PATH}, 100);
        }
        if (options.request === 'finished' || options.request === 'failed') {
          end('save', 1200, options.request === 'finished');
        }
      }
      return {document, state: 'done', clickedAt};
    }
    return {document, state: 'done'};
  });
  return {...studio, network};
}

it('skips reload and replay reads when Network.disable fails', async () => {
  vi.useFakeTimers({now: 100_000});
  try {
    const studio = networkReplay({request: 'finished', afterReload: ['on']});
    studio.network.disableNetwork.mockRejectedValue(
      new Error('Network.disable failed'),
    );
    const run = applyReplaySettings(studio, new AbortController().signal, {
      comments: false,
      unlistReplay: true,
    });
    await vi.advanceTimersByTimeAsync(2200);
    expect(await run).toEqual({
      chat: {status: 'off'},
      comments: {status: 'off'},
      replay: {status: 'failed', step: 'save'},
    });
    expect(studio.reload).not.toHaveBeenCalled();
    expect(studio.act.mock.calls.map(([action]) => action)).toEqual([
      'ready',
      'readReplay',
      'enableReplay',
      'saveReplay',
    ]);
    expect(studio.network.disableNetwork).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ['finished', 2200, 'replay save: request'],
  ['missing', 8000, 'replay save: 8 s'],
  ['failed', 8000, 'replay save: 8 s'],
  ['pending', 8000, 'replay save: 8 s'],
] as const)(
  'handles a %s Studio save request by reloading at %i ms amid status traffic',
  async (request, reloadAt, mark) => {
    vi.useFakeTimers({now: 100_000});
    try {
      const studio = networkReplay({request, afterReload: ['on']});
      const timeline = new StudioTimeline();
      const run = applyReplaySettings(studio, new AbortController().signal, {
        comments: false,
        unlistReplay: true,
        timeline,
      });

      await vi.advanceTimersByTimeAsync(reloadAt - 1);
      expect(studio.reload).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);

      expect((await run).replay).toEqual({status: 'on'});
      expect(studio.reload).toHaveBeenCalledOnce();
      const steps = timeline.snapshot().steps;
      expect(steps).toContainEqual([`replay.${mark}`, [reloadAt, 0]]);
      expect(steps.filter(([step]) => step.startsWith('replay.POST '))).toEqual(
        request === 'missing'
          ? []
          : [
              [
                `replay.POST ${SAVE_PATH}`,
                [100, request === 'pending' ? 7900 : 1100],
              ],
            ],
      );
      expect(studio.network.onNetworkEvent.mock.calls[0]?.[1].aborted).toBe(
        true,
      );
    } finally {
      vi.useRealTimers();
    }
  },
);

it.each(['on', 'off'] as const)(
  'retries once with the full wait when the early reload reads the old value and the final read is %s',
  async verified => {
    vi.useFakeTimers({now: 100_000});
    try {
      const studio = networkReplay({
        request: 'finished',
        afterReload: ['off', verified],
      });
      const timeline = new StudioTimeline();
      const captureFailure = vi.fn().mockResolvedValue('picture.jpg');
      const run = applyReplaySettings(studio, new AbortController().signal, {
        comments: false,
        unlistReplay: true,
        timeline,
        captureFailure,
      });

      await vi.advanceTimersByTimeAsync(2200);
      expect(studio.reload).toHaveBeenCalledOnce();
      expect(captureFailure).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(7999);
      expect(studio.reload).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1);

      expect((await run).replay).toEqual(
        verified === 'on'
          ? {status: 'on'}
          : {
              status: 'failed',
              step: 'verify',
              screenshot: 'picture.jpg',
              detail: undefined,
            },
      );
      expect(studio.reload).toHaveBeenCalledTimes(2);
      expect(
        studio.act.mock.calls
          .filter(
            ([action]) => action === 'enableReplay' || action === 'saveReplay',
          )
          .map(([action]) => action),
      ).toEqual(['enableReplay', 'saveReplay', 'enableReplay', 'saveReplay']);
      expect(captureFailure).toHaveBeenCalledTimes(verified === 'on' ? 0 : 1);
      expect(timeline.snapshot().steps).toEqual(
        expect.arrayContaining([
          ['replay.replay retry', [2200, 0]],
          ['replay.replay save: 8 s', [10200, 0]],
        ]),
      );
    } finally {
      vi.useRealTimers();
    }
  },
);

it('keeps verified dialog rows when the reload after changing replay fails', async () => {
  vi.useFakeTimers();
  try {
    const studio = page();
    studio.reload.mockRejectedValue(new Error('Reload failed'));
    studio.act.mockImplementation(async action => ({
      document: 1,
      state:
        action === 'readReplay' ||
        action === 'read' ||
        action === 'readComments'
          ? 'off'
          : 'done',
    }));
    const run = applyReplaySettings(studio, new AbortController().signal, {
      comments: false,
      unlistReplay: true,
    });
    await vi.advanceTimersByTimeAsync(8000);
    expect(await run).toEqual({
      chat: {status: 'off'},
      comments: {status: 'off'},
      replay: {status: 'failed', step: 'reload', detail: undefined},
    });
    expect(studio.reload).toHaveBeenCalledOnce();
    expect(
      studio.act.mock.calls.filter(([action]) => action === 'readReplay'),
    ).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it('keeps the confirmed chat result when comments do not match the requested setting after reload', async () => {
  const studio = page();
  const detail = 'page broadcast complete; comments on';
  studio.act.mockImplementation(
    async (action, _signal, {previousDocument} = {}) => ({
      state:
        action === 'readComments' ? 'on' : action === 'read' ? 'off' : 'done',
      document: previousDocument === undefined ? 1 : 2,
      ...(action === 'describe' ? {detail} : {}),
    }),
  );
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
  studio.act.mockImplementation(async (action, signal, context) =>
    action === 'readComments'
      ? {state: 'waiting', document: 1}
      : simulate(action, signal, context),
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
  {state: 'off', status: 'off'},
  {state: 'waiting', status: 'failed'},
] as const)(
  'does not write or reload for replay $state',
  async ({state, status}) => {
    const studio = page();
    const result = vi.fn<StudioResult>();
    const detail = 'replay row present; controls 0';
    studio.act.mockImplementation(async action => ({
      state:
        action === 'readReplay'
          ? state
          : action === 'read' || action === 'readComments'
            ? 'off'
            : 'done',
      document: 1,
      ...(action === 'describeReplay' ? {detail} : {}),
    }));
    const settings = await applyReplaySettings(
      studio,
      new AbortController().signal,
      {
        comments: false,
        unlistReplay: false,
        result,
        timeout: 30,
      },
    );
    expect(settings.replay).toEqual(
      status === 'off' ? {status} : {status, step: 'replay', detail},
    );
    expect(studio.reload).not.toHaveBeenCalled();
    expect(studio.act.mock.calls.map(([action]) => action)).not.toContain(
      'disableReplay',
    );
    expect(studio.act.mock.calls.map(([action]) => action)).not.toContain(
      'saveReplay',
    );
    expect(result.mock.calls.map(([row]) => row)).toContain('studioReplay');
  },
);

it.each([
  {mode: 'create', screenshot: 'studio-video-replay-120001.jpg'},
  {mode: 'take-over', screenshot: 'studio-video-replay-120025.jpg'},
  {mode: 'create', screenshot: undefined},
])(
  'captures the missing replay row once during $mode (picture $screenshot)',
  async ({mode, screenshot}) => {
    const studio = page();
    const captureFailure = vi.fn().mockResolvedValue(screenshot);
    const detail = 'replay row missing; additional settings absent';
    studio.act.mockImplementation(async action => {
      if (mode === 'take-over' && action === 'open') {
        expect(captureFailure).toHaveBeenCalledOnce();
      }
      return {
        state:
          action === 'readReplay'
            ? 'waiting'
            : action === 'read' || action === 'readComments'
              ? 'off'
              : 'done',
        document: 1,
        ...(action === 'describeReplay' ? {detail} : {}),
      };
    });
    const {signal} = new AbortController();
    const options = {
      captureFailure,
      comments: false,
      unlistReplay: true,
      timeout: 30,
    };
    const result = await (mode === 'create'
      ? applyReplaySettings(studio, signal, options)
      : readStudioSettings(studio, signal, options));
    expect(captureFailure).toHaveBeenCalledExactlyOnceWith(
      'replay',
      expect.any(AbortSignal),
    );
    expect(result).toEqual({
      chat: {status: 'off'},
      comments: {status: 'off'},
      replay: {
        status: 'failed',
        step: 'replay',
        detail,
        ...(screenshot && {screenshot}),
      },
    });
  },
);

it('retries missing replay in the same step and aborts its last read at 20 seconds', async () => {
  vi.useFakeTimers();
  const deadline = vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  });
  try {
    const studio = page();
    const captureFailure = vi.fn().mockResolvedValue(undefined);
    const attempts: number[] = [];
    const start = Date.now();
    studio.act.mockImplementation(async (action, signal) => {
      if (action !== 'readReplay') {
        return {
          state:
            action === 'read' || action === 'readComments' ? 'off' : 'done',
          document: 1,
        };
      }
      attempts.push(Date.now() - start);
      await new Promise<void>((resolve, reject) => {
        const listeners = new AbortController();
        const timer = setTimeout(() => {
          listeners.abort();
          resolve();
        }, 1500);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new Error('Replay read timed out'));
          },
          {once: true, signal: listeners.signal},
        );
      });
      return {state: 'waiting', document: 1};
    });
    const run = readStudioSettings(studio, new AbortController().signal, {
      captureFailure,
    });
    await vi.advanceTimersByTimeAsync(19_999);
    expect(attempts).toEqual(
      Array.from({length: 13}, (_, index) => 1600 * index),
    );
    expect(captureFailure).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await run).toMatchObject({
      chat: {status: 'off'},
      comments: {status: 'off'},
      replay: {status: 'failed', step: 'replay'},
    });
    expect(captureFailure).toHaveBeenCalledExactlyOnceWith(
      'replay',
      expect.any(AbortSignal),
    );
  } finally {
    deadline.mockRestore();
    vi.useRealTimers();
  }
});
