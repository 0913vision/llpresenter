import {expect, it, vi} from 'vitest';
import {bibleApi, bibleEndpoints} from '@contracts/ipc/bible';
import {createIpcPort, type IpcRendererPort} from '../../src/preload/port';
import {DEFAULT_BIBLE} from '@core/bible';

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
