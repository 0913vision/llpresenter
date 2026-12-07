import {describe, expect, it, vi} from 'vitest';
import {bibleApi, bibleEndpoints} from '@contracts/ipc/bible';
import {createIpcPort, type IpcRendererPort} from '../../src/preload/port';
import {DEFAULT_BIBLE} from '@core/bible';

describe('Bible AI preload contract', () => {
  it('checks chooser requests, returned indices, cancellation and the status query', async () => {
    const listeners = new Map<
      string,
      (event: unknown, ...args: unknown[]) => void
    >();
    const ipc = {
      invoke:
        vi.fn<(channel: string, ...args: unknown[]) => Promise<unknown>>(),
      send: vi.fn(),
      on: (
        channel: string,
        listener: (event: unknown, ...args: unknown[]) => void,
      ) => listeners.set(channel, listener),
      removeListener: (channel: string) => listeners.delete(channel),
    } satisfies IpcRendererPort;
    const log = vi.fn();
    const api = bibleApi(createIpcPort(ipc, log));
    const request = {
      lookupId: 'lookup-1',
      fullText: 'one two',
      remaining: 'one two',
      candidates: ['one', 'one two'],
    };
    ipc.invoke.mockResolvedValueOnce(1);
    expect(await api.chooseBoundary(request)).toBe(1);
    expect(ipc.invoke).toHaveBeenLastCalledWith(
      bibleEndpoints.chooseBoundary.channel,
      request,
    );
    ipc.invoke.mockResolvedValueOnce(2);
    await expect(api.chooseBoundary(request)).rejects.toThrow('Bad reply');
    await expect(
      api.chooseBoundary({...request, candidates: []}),
    ).rejects.toThrow('Bad request');
    expect(ipc.invoke).toHaveBeenCalledTimes(2);
    ipc.invoke.mockResolvedValueOnce(true);
    expect(await api.cancelBoundary({lookupId: request.lookupId})).toBe(true);
    ipc.invoke.mockResolvedValueOnce('true');
    await expect(
      api.cancelBoundary({lookupId: request.lookupId}),
    ).rejects.toThrow('Bad reply');
    const state = {status: 'ready', available: true, reason: ''};
    ipc.invoke.mockResolvedValueOnce(state);
    expect(await api.getLlmStatus()).toEqual(state);
    ipc.invoke.mockResolvedValueOnce({...state, available: false});
    await expect(api.getLlmStatus()).rejects.toThrow();
    expect(log).toHaveBeenCalledTimes(4);
  });
});

it('validates the available translations query reply', async () => {
  const invoke = vi.fn<IpcRendererPort['invoke']>();
  const api = bibleApi(
    createIpcPort(
      {
        invoke,
        send: vi.fn(),
        on: vi.fn(),
        removeListener: vi.fn(),
      },
      vi.fn(),
    ),
  );
  invoke.mockResolvedValueOnce([DEFAULT_BIBLE]);
  await expect(api.getTranslations()).resolves.toEqual([DEFAULT_BIBLE]);
  expect(invoke).toHaveBeenCalledWith(bibleEndpoints.translations.channel);
  invoke.mockResolvedValueOnce([DEFAULT_BIBLE, DEFAULT_BIBLE]);
  await expect(api.getTranslations()).rejects.toThrow('Bad reply');
});
