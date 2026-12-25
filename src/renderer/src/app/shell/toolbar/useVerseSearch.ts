import {useEffect, useRef, useState} from 'react';
import {defaultTranslationOf, verseQuery} from '@core/bible';
import {BIBLE_LOOKUP_LIMITS} from '@core/schema/bible/bibleLookup';
import type {BibleSearchReply} from '@core/schema/bible/bibleSearch';
import {DEFAULT_BIBLE_ID} from '@core/schema/common/ids';
import {useSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import {useQuickTranslation} from '@renderer/features/quick/quickTranslation';
import {logFailure} from '@renderer/platform/logFailure';

export function useVerseSearch(query: string, limit: number, focused = false) {
  const selected = useQuickTranslation(view => view.selected);
  const settings = useSettingsDocument('bible', '성경', undefined);
  const translation =
    selected ??
    defaultTranslationOf(settings?.value.translations ?? []) ??
    DEFAULT_BIBLE_ID;
  const input = query.trim();
  const [reply, setReply] = useState<BibleSearchReply & {failed?: boolean}>();
  const [busy, setBusy] = useState(false);
  const {words, reference} = verseQuery(input);
  const searchable =
    input.length <= BIBLE_LOOKUP_LIMITS.input &&
    (words.length > 0 || reference !== undefined);
  const previous = useRef<
    {translation: string; searchable: boolean} | undefined
  >(undefined);
  useEffect(() => {
    const api = window.llp;
    if (!api) return;

    const prior = previous.current;
    previous.current = {translation, searchable};
    if (
      !searchable &&
      (!prior || (prior.translation === translation && !prior.searchable))
    ) {
      return;
    }
    // NOTE(0913vision): An empty request also drops the previous edition when the field is idle.
    const term = searchable ? input : '';

    let active = true;

    api.bible
      .search({input: term, translation, limit})
      .then(
        value => {
          if (active) setReply(value);
        },
        (error: unknown) => {
          logFailure(api, 'Could not search Bible verses', error);
          if (active) {
            setReply({
              input: term,
              translation,
              count: 0,
              hits: [],
              failed: true,
            });
          }
        },
      )
      .finally(() => {
        if (active) setBusy(false);
      })
      .catch((error: unknown) => console.error(error));
    return () => {
      active = false;
    };
  }, [input, translation, limit, searchable]);
  const current =
    reply?.input === input && reply.translation === translation
      ? reply
      : undefined;
  const pending = searchable && current === undefined;
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setBusy(true), 300);
    return () => clearTimeout(timer);
  }, [pending, translation]);
  useEffect(() => {
    const api = window.llp;
    if (!focused || !api || searchable) return;
    api.bible
      .search({input: '', translation, limit, warm: true})
      .catch((error: unknown) =>
        logFailure(api, 'Could not prepare Bible search', error),
      );
  }, [focused, translation, limit, searchable]);
  return {
    hits: current?.hits ?? [],
    count: current?.count ?? 0,
    translation,
    pending,
    failed: current?.failed === true,
    busy: pending && busy,
  };
}
