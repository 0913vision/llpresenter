import {useEffect, useState} from 'react';
import type {BibleApi} from '@contracts/ipc/bible';
import type {Translation} from '@core/schema/bible/bible';
import {logFailure} from '../logFailure';

interface TranslationRead {
  readonly api: BibleApi;
  readonly key: string;
  readonly translations: readonly Translation[] | null;
}

class Catalog {
  followers = 0;
  result: TranslationRead | null = null;
  readonly ready: Promise<TranslationRead>;

  constructor(api: BibleApi, key: string) {
    const receive = (
      translations: readonly Translation[] | null,
    ): TranslationRead => {
      this.result = {api, key, translations};
      return this.result;
    };
    this.ready = api.getTranslations().then(receive, (error: unknown) => {
      reportCatalogFailure(error);
      return receive(null);
    });
  }
}

const catalogs = new WeakMap<BibleApi, Map<string, Catalog>>();

function reportCatalogFailure(error: unknown): void {
  logFailure(window.llp, 'Could not read available Bible translations', error);
}

function catalogOf(
  entries: Map<string, Catalog>,
  api: BibleApi,
  key: string,
): Catalog {
  const known = entries.get(key);
  if (known !== undefined) return known;
  const catalog = new Catalog(api, key);
  entries.set(key, catalog);
  return catalog;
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
    const entries = catalogs.get(api) ?? new Map<string, Catalog>();
    catalogs.set(api, entries);
    const catalog = catalogOf(entries, api, key);
    catalog.followers++;
    let active = true;
    catalog.ready
      .then(result => {
        if (active) setRead(result);
      })
      .catch(reportCatalogFailure);
    return () => {
      active = false;
      catalog.followers--;
      if (catalog.followers === 0) entries.delete(key);
    };
  }, [api, key]);
  const current =
    read?.api === api && read?.key === key
      ? read
      : api === undefined || key === undefined
        ? null
        : catalogs.get(api)?.get(key)?.result;
  return {
    translations: current?.translations ?? null,
    failed: current?.translations === null,
  };
}
