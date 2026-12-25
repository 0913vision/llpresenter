import type {LlpApi} from '@contracts/ipc/api';
import type {Slide} from '@core/schema/slides/slide';
import {songSlidesOf} from '@core/schema/songs/song';
import {useOpenService} from '@renderer/session/service/openService';
import {useSongDraft} from '@renderer/features/songs/draft';
import {withinLookupTimeout} from '@renderer/session/lookupTimeout';
import {logFailure} from '@renderer/platform/logFailure';
import {useEffect, useState} from 'react';
import type {ThemeId} from '@core/schema/common/ids';
import {hasSlides, type ServiceItem} from '@core/schema/services/service';
import {countServiceItemUses} from '@renderer/features/service/serviceItemUsage';

/** The number of items with slides of a theme, or why it isn't known. */
export type ThemeUsage = number | 'loading' | 'failed';

function usesTheme(item: ServiceItem, theme: ThemeId): boolean {
  return hasSlides(item) && item.slides.some(slide => slide.theme === theme);
}

/** Counts the items that use a theme while `enabled`. */
export function useThemeUsage(
  theme: ThemeId | undefined,
  enabled: boolean,
): ThemeUsage {
  const [counted, setCounted] = useState<{
    readonly theme: ThemeId;
    readonly usage: number | 'failed';
  } | null>(null);
  const api = window.llp;
  useEffect(() => {
    if (!enabled || api === undefined || theme === undefined) return;
    const controller = new AbortController();
    countServiceItemUses(api, item => usesTheme(item, theme), controller.signal)
      .then(usage => setCounted({theme, usage}))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        logFailure(api, 'Could not count the items that use a theme', error);
        setCounted({theme, usage: 'failed'});
      });
    return () => {
      controller.abort();
      setCounted(null);
    };
  }, [api, enabled, theme]);
  return counted !== null && counted.theme === theme
    ? counted.usage
    : 'loading';
}

const READ_BATCH = 8;

async function countDocuments<T>(
  source: {
    list(): Promise<ReadonlyArray<{id: string}>>;
    get(id: string): Promise<T | null>;
  },
  count: (document: T) => number,
  openId: string | undefined,
): Promise<number> {
  const entries = await withinLookupTimeout(() => source.list());
  let total = 0;
  for (let start = 0; start < entries.length; start += READ_BATCH) {
    const batch = entries.slice(start, start + READ_BATCH);
    const documents = await Promise.all(
      batch
        .filter(entry => entry.id !== openId)
        .map(entry => withinLookupTimeout(() => source.get(entry.id))),
    );
    for (const document of documents) {
      if (document !== null) total += count(document);
    }
  }
  return total;
}

/** Counts explicit slide references, using the open copies in place of their saved versions. */
export async function countThemeSlides(
  api: LlpApi,
  theme: ThemeId,
): Promise<number> {
  const service = useOpenService.getState().service;
  const draft = useSongDraft.getState().draft;
  const slides = (items: readonly Slide[]) =>
    items.filter(slide => slide.theme === theme).length;
  const order = (items: readonly ServiceItem[]) =>
    items.reduce(
      (total, item) => total + (hasSlides(item) ? slides(item.slides) : 0),
      0,
    );
  const counts = await Promise.all([
    countDocuments(
      api.services,
      document => order(document.service.order),
      service?.id,
    ),
    countDocuments(
      api.templates,
      document => order(document.template.order),
      undefined,
    ),
    countDocuments(
      api.songs,
      document => slides(songSlidesOf(document.song)),
      draft?.document?.song.id,
    ),
  ]);
  return (
    counts.reduce((total, count) => total + count, 0) +
    (service ? order(service.order) : 0) +
    (draft ? slides(songSlidesOf(draft.song)) : 0)
  );
}
