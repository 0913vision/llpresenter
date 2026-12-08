import {expect, it, vi} from 'vitest';
import {
  disableStudioChat,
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

it('turns chat off, waits for save and reads a fresh Studio document', async () => {
  const studio = page();
  expect(await disableStudioChat(studio, new AbortController().signal)).toEqual(
    {status: 'off'},
  );
  expect(
    studio.act.mock.calls.map(([action, , document]) => [action, document]),
  ).toEqual([
    ['ready', undefined],
    ['open', undefined],
    ['customize', undefined],
    ['read', undefined],
    ['disable', undefined],
    ['save', undefined],
    ['saved', undefined],
    ['ready', 1],
    ['open', 1],
    ['customize', 1],
    ['read', 1],
  ]);
  expect(studio.navigate).toHaveBeenCalledOnce();
  expect(studio.reload).toHaveBeenCalledOnce();
  const saved = studio.act.mock.invocationCallOrder[6] ?? Infinity;
  const reload = studio.reload.mock.invocationCallOrder[0] ?? 0;
  const readBack = studio.act.mock.invocationCallOrder[10] ?? 0;
  expect(saved).toBeLessThan(reload);
  expect(reload).toBeLessThan(readBack);
});

it.each([1, 2])(
  'does not confirm chat off after a failed read-back in document %s',
  async document => {
    const studio = page();
    studio.act.mockImplementation(async (action, _signal, prior) => ({
      state: action === 'read' ? 'on' : 'done',
      document: prior === undefined ? 1 : document,
    }));
    expect(
      await disableStudioChat(studio, new AbortController().signal, 30),
    ).toEqual({status: 'failed', step: document === 1 ? 'reload' : 'verify'});
  },
);

it('verifies already disabled chat without writing to Studio', async () => {
  const studio = page();
  studio.act.mockImplementation(async (action, _signal, prior) => ({
    state: action === 'read' ? 'off' : 'done',
    document: prior === undefined ? 1 : 2,
  }));
  expect(await disableStudioChat(studio, new AbortController().signal)).toEqual(
    {status: 'off'},
  );
  const actions = studio.act.mock.calls.map(([action]) => action);
  expect(actions).toEqual([
    'ready',
    'open',
    'customize',
    'read',
    'ready',
    'open',
    'customize',
    'read',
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
    await disableStudioChat(studio, new AbortController().signal, 30),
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
    await disableStudioChat(studio, new AbortController().signal, 30),
  ).toStrictEqual({status: 'failed', step: 'edit', detail: undefined});
});

it('reports a signed-out page without clicking anything', async () => {
  const studio = page();
  studio.act.mockResolvedValue({state: 'signed-out', document: 1});
  expect(await disableStudioChat(studio, new AbortController().signal)).toEqual(
    {status: 'signed-out'},
  );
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
      state: action === 'read' ? (prior === undefined ? 'on' : 'off') : 'done',
      document: prior === undefined ? 1 : 2,
    };
  });
  expect(
    await disableStudioChat(studio, new AbortController().signal, 30),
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
    await disableStudioChat(studio, new AbortController().signal, 30),
  ).toStrictEqual({status: 'off'});
  expect(
    studio.act.mock.calls.filter(([action]) => action === 'saved'),
  ).toHaveLength(1);
});
