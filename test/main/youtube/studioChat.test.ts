import {expect, it, vi} from 'vitest';
import {
  applyStudioSettings,
  probeStudioAccount,
  type StudioPage,
} from '@main/youtube/studioChat';

function page() {
  const act = vi.fn<StudioPage['act']>(
    async (action, _signal, previousDocument) => ({
      state:
        action === 'read'
          ? previousDocument === undefined
            ? 'on'
            : 'off'
          : 'done',
      document: previousDocument === undefined ? 1 : 2,
    }),
  );
  return {
    act,
    navigate: vi.fn<StudioPage['navigate']>().mockResolvedValue(undefined),
    reload: vi.fn<StudioPage['reload']>().mockResolvedValue(undefined),
  };
}

it.each([true, false])(
  'sets comments to %s and turns chat off with one save before verifying both',
  async comments => {
    const studio = page();
    const expected = comments ? 'on' : 'off';
    const initial = comments ? 'off' : 'on';
    const simulate = studio.act.getMockImplementation();
    if (!simulate) throw new Error('Missing Studio fixture');
    studio.act.mockImplementation(async (action, signal, previousDocument) =>
      action === 'readComments'
        ? {
            state: previousDocument === undefined ? initial : expected,
            document: previousDocument === undefined ? 1 : 2,
          }
        : simulate(action, signal, previousDocument),
    );
    expect(
      await applyStudioSettings(studio, new AbortController().signal, {
        comments,
      }),
    ).toEqual({
      chat: {status: 'off'},
      comments: {status: expected},
    });
    const actions = studio.act.mock.calls.map(([action, , document]) => [
      action,
      document,
    ]);
    expect(actions).toEqual([
      ['ready', undefined],
      ['open', undefined],
      ['details', undefined],
      ['readComments', undefined],
      [comments ? 'enableComments' : 'disableComments', undefined],
      ['customize', undefined],
      ['read', undefined],
      ['disable', undefined],
      ['save', undefined],
      ['saved', undefined],
      ['ready', 1],
      ['open', 1],
      ['customize', 1],
      ['read', 1],
      ['details', 1],
      ['readComments', 1],
      ['closeComments', 1],
    ]);
    expect(studio.navigate).toHaveBeenCalledOnce();
    expect(studio.reload).toHaveBeenCalledOnce();
    const saved =
      studio.act.mock.invocationCallOrder[
        actions.findIndex(([action]) => action === 'saved')
      ] ?? Infinity;
    const reload = studio.reload.mock.invocationCallOrder[0] ?? 0;
    const readBack =
      studio.act.mock.invocationCallOrder[
        actions.findLastIndex(([action]) => action === 'readComments')
      ] ?? 0;
    expect(saved).toBeLessThan(reload);
    expect(reload).toBeLessThan(readBack);
  },
);

it.each([1, 2])(
  'does not confirm chat off after a failed read-back in document %s',
  async document => {
    const studio = page();
    studio.act.mockImplementation(async (action, _signal, prior) => ({
      state: action === 'read' || action === 'readComments' ? 'on' : 'done',
      document: prior === undefined ? 1 : document,
    }));
    expect(
      (
        await applyStudioSettings(studio, new AbortController().signal, {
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
    await applyStudioSettings(studio, new AbortController().signal, {
      comments: true,
    }),
  ).toEqual({chat: {status: 'off'}, comments: {status: 'on'}});
  const actions = studio.act.mock.calls.map(([action]) => action);
  expect(actions).toEqual([
    'ready',
    'open',
    'details',
    'readComments',
    'closeComments',
    'customize',
    'read',
    'ready',
    'open',
    'customize',
    'read',
    'details',
    'readComments',
    'closeComments',
  ]);
  expect(studio.reload).toHaveBeenCalledOnce();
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
      await applyStudioSettings(studio, new AbortController().signal, {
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
      await applyStudioSettings(studio, new AbortController().signal, {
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
    }),
  ).toEqual({chat: {status: 'signed-out'}, comments: {status: 'signed-out'}});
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
  studio.act.mockImplementation(async (action, _signal, prior) => {
    if (action === 'saved') {
      return {state: toast ? 'done' : 'waiting', document: 1};
    }
    return {
      state:
        action === 'read'
          ? prior === undefined
            ? 'on'
            : 'off'
          : action === 'readComments'
            ? 'on'
            : 'done',
      document: prior === undefined ? 1 : 2,
    };
  });
  expect(
    (
      await applyStudioSettings(studio, new AbortController().signal, {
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
  expect(
    (
      await applyStudioSettings(studio, new AbortController().signal, {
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
    await applyStudioSettings(studio, new AbortController().signal, {
      comments: false,
    }),
  ).toEqual({
    chat: {status: 'off'},
    comments: {status: 'failed', step: 'comments', detail},
  });
});

it('still turns off chat when Studio does not expose the comments control', async () => {
  const studio = page();
  studio.act.mockImplementation(async (action, _signal, previousDocument) => ({
    state:
      action === 'readComments'
        ? 'waiting'
        : action === 'read'
          ? previousDocument === undefined
            ? 'on'
            : 'off'
          : 'done',
    document: previousDocument === undefined ? 1 : 2,
  }));
  expect(
    await applyStudioSettings(studio, new AbortController().signal, {
      comments: false,
      timeout: 30,
    }),
  ).toMatchObject({
    chat: {status: 'off'},
    comments: {status: 'failed', step: 'comments'},
  });
  expect(studio.act.mock.calls.map(([action]) => action)).toContain('save');
});
