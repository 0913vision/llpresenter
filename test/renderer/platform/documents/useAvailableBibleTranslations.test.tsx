import {act, renderHook} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {bibleDocument, panelApi} from '@fixtures/contracts/ipc/bibleApi';
import {useAvailableBibleTranslations} from '@renderer/platform/documents/useAvailableBibleTranslations';

it('gives a new Bible panel its indexed choices in its first render', async () => {
  const {api} = panelApi();
  const translations = bibleDocument().value.translations;
  const getTranslations = vi
    .spyOn(api.bible, 'getTranslations')
    .mockResolvedValue(translations);
  const quick = renderHook(() =>
    useAvailableBibleTranslations(api.bible, translations),
  );
  await act(async () => undefined);
  const panel = renderHook(() =>
    useAvailableBibleTranslations(api.bible, translations),
  );
  expect(panel.result.current.translations).toEqual(translations);
  expect(getTranslations).toHaveBeenCalledTimes(1);
  quick.unmount();
  panel.unmount();
  const reopened = renderHook(() =>
    useAvailableBibleTranslations(api.bible, translations),
  );
  expect(reopened.result.current.translations).toBeNull();
  expect(getTranslations).toHaveBeenCalledTimes(2);
  await act(async () => undefined);
  reopened.unmount();
});
