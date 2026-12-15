import {expect, it, vi} from 'vitest';
import {parseStudioNetworkEvent} from '@core/schema/youtube/studioProtocol';
import {
  applyStudioSettings,
  probeStudioAccount,
  readStudioSettings,
  type StudioPage,
  type StudioResult,
} from '@main/youtube/studioChat';
import {StudioTimeline} from '@main/youtube/studioTimeline';

import {StudioReplaySave} from '@main/youtube/studioReplaySave';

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
    watchReplaySave: vi.fn<StudioPage['watchReplaySave']>(
      async () => new StudioReplaySave(),
    ),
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
      act: (action, signal, context) =>
        action === 'readReplay'
          ? Promise.resolve({
              state: 'off',
              document: (context?.previousDocument ?? 0) + 1,
            })
          : studio.act(action, signal, context),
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
      ['closeDialog', undefined],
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
    'closeDialog',
  ]);
  expect(studio.reload).not.toHaveBeenCalled();
  expect(result.mock.calls).toEqual([
    ['studioComments', {status: 'on'}],
    ['studioChat', {status: 'off'}],
    ['studioReplay', {status: 'off'}],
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
    {previousDocument: undefined, replayReadMs: undefined},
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
    const replay = {status: state === 'signed-out' ? 'signed-out' : 'off'};
    expect(
      await applyStudioSettings(studio, new AbortController().signal, {
        comments: false,
        unlistReplay: false,
        result,
      }),
    ).toEqual({chat: {status: 'off'}, comments, replay});
    expect(result.mock.calls).toEqual([
      ['studioChat', {status: 'off'}],
      ['studioComments', comments],
      ['studioReplay', replay],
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
    'closeDialog',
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

function sendNetwork(
  save: StudioReplaySave,
  method: string,
  params: object,
): void {
  const event = parseStudioNetworkEvent(
    JSON.stringify({sessionId: 'studio', method, params}),
    'studio',
  );
  if (!event) throw new Error('Invalid Studio network fixture');
  save.receive(event);
}

function replayRequest(save: StudioReplaySave, duration: number | null): void {
  sendNetwork(save, 'Network.requestWillBeSent', {
    requestId: 'save',
    type: 'Fetch',
    timestamp: performance.now() / 1000,
    wallTime: (performance.timeOrigin + performance.now()) / 1000,
    request: {
      method: 'POST',
      url: 'https://studio.youtube.com/api/save?secret=1#fragment',
    },
  });
  if (duration === null) return;
  setTimeout(() => {
    sendNetwork(save, 'Network.loadingFinished', {
      requestId: 'save',
      timestamp: performance.now() / 1000,
    });
  }, duration);
}

it('keeps waiting for an XHR started during the quiet period and ignores traffic from before the click', async () => {
  vi.useFakeTimers({toFake: ['Date', 'setTimeout', 'clearTimeout']});
  const started = Date.now();
  vi.stubGlobal('performance', {
    timeOrigin: 0,
    now: () => Date.now() - started,
  });
  try {
    using save = new StudioReplaySave();
    const timeline = new StudioTimeline();
    sendNetwork(save, 'Network.requestWillBeSent', {
      requestId: 'earlier',
      type: 'XHR',
      timestamp: -1,
      wallTime: -1,
      request: {url: 'https://studio.youtube.com/earlier'},
    });
    replayRequest(save, 9000);
    const reload = vi.fn();
    const waiting = save
      .wait(0, new AbortController().signal, timeline)
      .then(reload);
    await vi.advanceTimersByTimeAsync(9300);
    sendNetwork(save, 'Network.requestWillBeSent', {
      requestId: 'later',
      type: 'XHR',
      timestamp: 9.3,
      wallTime: 9.3,
      request: {url: 'https://studio.youtube.com/later'},
    });
    await vi.advanceTimersByTimeAsync(2699);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await waiting;
    expect(timeline.snapshot().steps).toEqual([
      ['POST /api/save', [0, 9000]],
      ['/later', [9300, 2700]],
      ['replay save: cap', [12000, 0]],
    ]);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it.each([
  {
    dialogToast: true,
    duration: 1200,
    delay: 8000,
    reason: '8 s',
    retry: null,
    replay: 'on',
  },
  {
    dialogToast: true,
    duration: undefined,
    delay: 8000,
    reason: '8 s',
    retry: null,
    replay: 'on',
  },
  {
    dialogToast: false,
    duration: 1200,
    delay: 8000,
    reason: '8 s',
    retry: null,
    replay: 'on',
  },
  {
    dialogToast: true,
    duration: 9000,
    delay: 9500,
    reason: 'requests',
    retry: 9000,
    replay: 'on',
  },
  {
    dialogToast: true,
    duration: null,
    delay: 12000,
    reason: 'cap',
    retry: null,
    replay: 'on',
  },
  {
    dialogToast: true,
    duration: 1200,
    delay: 8000,
    reason: '8 s',
    retry: 1200,
    replay: 'failed',
  },
] as const)(
  'verifies the dialog first and reports replay $replay (toast $dialogToast, request duration $duration, retry duration $retry)',
  async ({dialogToast, duration, delay, reason, retry, replay}) => {
    vi.useFakeTimers({toFake: ['Date', 'setTimeout', 'clearTimeout']});
    const started = Date.now();
    vi.stubGlobal('performance', {
      timeOrigin: 0,
      now: () => Date.now() - started,
    });
    try {
      const studio = page();
      const timeline = new StudioTimeline();
      const events: string[] = [];
      const reloads: number[] = [];
      let document = 1;
      let editOpen = false;
      let dialogSaved = false;
      let replayWrites = 0;
      let watcher = new StudioReplaySave();
      const result = vi.fn<StudioResult>((...[row]) => {
        events.push(row);
      });

      studio.watchReplaySave.mockImplementation(async () => {
        watcher = new StudioReplaySave();
        return watcher;
      });
      studio.reload.mockImplementation(async () => {
        events.push('reload');
        if (replayWrites) reloads.push(performance.now());
        document += 1;
        editOpen = false;
      });
      studio.act.mockImplementation(
        async (action, _, {previousDocument: prior} = {}) => {
          events.push(action);
          if (prior !== undefined) expect(document).toBe(prior + 1);
          if (action === 'open') editOpen = true;
          if (action === 'closeDialog') editOpen = false;
          if (action === 'save') {
            dialogSaved = true;
            editOpen = false;
          }
          if (action === 'saved' && !dialogToast) {
            throw new Error('Toast unavailable');
          }
          if (action === 'readReplay') {
            expect(result.mock.calls.map(([row]) => row)).toEqual([
              'studioChat',
              'studioComments',
            ]);
            expect(editOpen).toBe(false);
          }
          if (action === 'enableReplay') {
            replayWrites += 1;
            const requestDuration = replayWrites === 1 ? duration : retry;
            if (requestDuration !== undefined) {
              replayRequest(watcher, requestDuration);
            }
          }
          return {
            document,
            state:
              action === 'readReplay'
                ? replay === 'on' && reloads.length >= (retry ? 2 : 1)
                  ? 'on'
                  : 'off'
                : action === 'read' || action === 'readComments'
                  ? dialogSaved && (dialogToast || document > 1)
                    ? 'off'
                    : 'on'
                  : 'done',
          };
        },
      );

      const run = applyStudioSettings(studio, new AbortController().signal, {
        comments: false,
        unlistReplay: true,
        timeout: 30,
        timeline,
        result,
      });
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(reloads).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(reloads).toEqual([delay]);
      if (retry) {
        await vi.advanceTimersByTimeAsync(delay - 1);
        expect(reloads).toEqual([delay]);
        await vi.advanceTimersByTimeAsync(1);
        expect(reloads).toEqual([delay, delay * 2]);
      }
      expect(await run).toEqual({
        chat: {status: 'off'},
        comments: {status: 'off'},
        replay:
          replay === 'on'
            ? {status: 'on'}
            : {status: 'failed', step: 'verify', detail: undefined},
      });
      expect(result.mock.calls).toHaveLength(3);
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
        'readReplay',
      ]);
      expect(studio.reload).toHaveBeenCalledTimes(
        reloads.length + (dialogToast ? 0 : 1),
      );
      expect(events.filter(event => event === 'readReplay')).toHaveLength(
        reloads.length + 1,
      );
      expect(replayWrites).toBe(retry ? 2 : 1);
      const steps = timeline.snapshot().steps;
      expect(
        steps
          .map(([step]) => step)
          .filter(step => step.startsWith('replay save:')),
      ).toEqual([
        `replay save: ${reason}`,
        ...(retry ? [`replay save: ${reason}`] : []),
      ]);
      expect(steps.some(([step]) => step === 'replay retry')).toBe(
        retry !== null,
      );
      expect(steps.filter(([step]) => step.startsWith('POST'))).toEqual(
        duration !== undefined
          ? [
              ['POST /api/save', [0, duration ?? delay]],
              ...(retry ? [['POST /api/save', [delay, retry]]] : []),
            ]
          : [],
      );
    } finally {
      vi.unstubAllGlobals();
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
    const run = applyStudioSettings(studio, new AbortController().signal, {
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
    const settings = await applyStudioSettings(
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
    expect(studio.watchReplaySave).not.toHaveBeenCalled();
    expect(studio.act.mock.calls.map(([action]) => action)).not.toContain(
      'disableReplay',
    );
    expect(studio.act.mock.calls.map(([action]) => action)).not.toContain(
      'saveReplay',
    );
    expect(result.mock.calls.map(([row]) => row).at(-1)).toBe('studioReplay');
  },
);
