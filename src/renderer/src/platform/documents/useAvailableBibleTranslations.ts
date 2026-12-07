import {useEffect, useState} from 'react';
import type {BibleApi} from '@contracts/ipc/bible';
import type {Translation} from '@core/schema/bible/bible';
import {logFailure} from '../logFailure';

interface TranslationRead {
  readonly api: BibleApi;
  readonly key: string;
  readonly translations: readonly Translation[] | null;
}

/** Reads the indexed choices again when the Bible settings change. */
export function useAvailableBibleTranslations(
  api: BibleApi | undefined,
  configured: readonly Translation[] | undefined,
) {
  const key = configured === undefined ? undefined : JSON.stringify(configured);
  const [read, setRead] = useState<TranslationRead | null>(null);
  useEffect(() => {
    if (api === undefined || key === undefined) return undefined;
    let active = true;
    api.getTranslations().then(
      value => {
        if (!active) return;
        setRead({api, key, translations: value});
      },
      (error: unknown) => {
        if (!active) return;
        logFailure(
          window.llp,
          'Could not read available Bible translations',
          error,
        );
        setRead({api, key, translations: null});
      },
    );
    return () => {
      active = false;
    };
  }, [api, key]);
  const current = read?.api === api && read?.key === key ? read : null;
  return {
    translations: current?.translations ?? null,
    failed: current?.translations === null,
  };
}
