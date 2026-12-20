import {useCallback, useEffect, useMemo, useState} from 'react';
import type {LibrarySong} from '@core/schema/services/contentDocuments';
import type {LibrarySearchResult} from '@core/schema/songs/librarySearch';
import type {NoticeAction} from '@renderer/ui/popups/notices';
import {libraryRows, searchAllPages, type LibraryRow} from './librarySearch';
import type {LibraryApi} from './useLibrary';

const noRows: readonly LibraryRow[] = [];

/**
 * The search box of the 라이브러리: the rows the typed text leaves, searched
 * in every page of the songs again when the list or a song changes.
 */
export function useLibrarySearch({
  api,
  songs,
  score,
  report,
  isActive,
}: {
  readonly api: LibraryApi;
  readonly songs: readonly LibrarySong[];
  readonly score?: true | undefined;
  readonly report: (cause: 'search', action: NoticeAction) => void;
  readonly isActive: () => boolean;
}) {
  const [query, setQuery] = useState('');
  const [version, setVersion] = useState(0);
  const [settled, setSettled] = useState<{
    query: string;
    songs: readonly LibrarySong[];
    version: number;
    result: LibrarySearchResult | null;
  } | null>(null);
  const searching =
    query !== '' &&
    (settled?.query !== query ||
      settled.songs !== songs ||
      settled.version !== version);
  useEffect(() => {
    if (query === '') return undefined;
    let current = true;
    const settle = (result: LibrarySearchResult | null): void => {
      if (current) setSettled({query, songs, version, result});
    };
    void searchAllPages(api.library.search, {
      query,
      total: songs.length,
      score,
      stale: () => !current,
    }).then(settle, () => {
      if (current) {
        settle(null);
        report('search', {
          icon: 'refresh',
          label: '다시 검색',
          onSelect: () => {
            if (isActive()) setVersion(value => value + 1);
          },
        });
      }
    });
    return () => {
      current = false;
    };
  }, [api, query, songs, score, version, report, isActive]);
  const search = searching ? null : (settled?.result ?? null);
  const answered = useMemo(
    () => (searching ? null : libraryRows(songs, query, search)),
    [searching, songs, query, search],
  );
  // NOTE(0913vision): While the typed text changes, the rows shown last stay
  // until the new search answers, so each key does not empty the list and
  // draw it again. A changed song can make old matches wrong, so they go.
  const [held, setHeld] = useState<readonly LibraryRow[]>(answered ?? []);
  if (answered !== null && answered !== held) setHeld(answered);
  const songsChanged =
    settled !== null &&
    settled.query === query &&
    (settled.songs !== songs || settled.version !== version);
  const visible = answered ?? (songsChanged ? noRows : held);
  return {
    query,
    visible,
    searching,
    /** The search for the current query has answered. */
    searched: query !== '' && search?.query === query,
    change: (value: string): void => {
      if (value === query) return;
      setSettled(null);
      setQuery(value);
    },
    /** Searches again; a song changed. */
    again: useCallback(() => {
      setVersion(value => value + 1);
    }, []),
  };
}
