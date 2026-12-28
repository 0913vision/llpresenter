import {readVerse} from '@renderer/features/bible/adjacent/verseLookup';
import {useLive} from '@renderer/session/live';
import {
  beginOutputRequest,
  isOutputRequestCurrent,
} from '@renderer/session/show/showOutput';
import {logFailure} from '@renderer/platform/logFailure';
import {useEffect, useEffectEvent, useRef, useState} from 'react';
import type {SongId} from '@core/schema/common/ids';
import type {LibrarySearchMatch} from '@core/schema/songs/librarySearch';
import {openLibrarySong} from '@renderer/session/show/showLibrary';
import {type Notice, warningNotice} from '@renderer/ui/popups/notices';
import {useShow} from '@renderer/session/show/showStore';
import {withinLookupTimeout} from '@renderer/session/lookupTimeout';
import {openBiblePassage} from '@renderer/features/bible/passageActions';
import {quickDisplay} from '@renderer/features/quick/quickPassage';
import {useBibleDefaults} from '@renderer/features/service/items/useBibleDefaults';
import {usePaletteInsert} from '@renderer/features/service/items/usePaletteInsert';
import {
  passageSettingsOf,
  newBibleItem,
} from '@renderer/features/service/items/passageItems';
import {
  insertNewItem,
  rowAfterSelected,
} from '@renderer/session/service/insertIntoOrder';
import type {BibleLookupRequest} from '@core/schema/bible/bibleLookup';
import {workspaceJump} from '@renderer/session/navigationHistory';
import {
  songLoadFailed,
  songNotFound,
} from '@renderer/features/songs/library/readLibrarySong';

/** The most matches per kind the toolbar search shows at once. */
export const TOOLBAR_SEARCH_LIMIT = 20;

/** A search's answer: its query, the matches, and whether it failed or runs. */
export interface SearchReply {
  readonly query: string;
  readonly matches: readonly LibrarySearchMatch[];
  readonly failed: boolean;
  readonly loading: boolean;
}

const noMatches: readonly LibrarySearchMatch[] = [];
const noReply: SearchReply = {
  query: '',
  matches: noMatches,
  failed: false,
  loading: false,
};

function problem(title: string, name?: string): Notice {
  return warningNotice('toolbar-search', title, name ? [name] : undefined);
}

// NOTE(0913vision): The query includes text that is still composing. The
// Windows Korean IME keeps each syllable in a composition, and the last one
// stays open while the operator pauses, so waiting for confirmation would show
// no list for a Korean query.
/**
 * Searches the library for a query, again whenever a song changes: the
 * toolbar's list asks for TOOLBAR_SEARCH_LIMIT matches, the 검색 결과 for all.
 */
export function useSearchReply({
  enabled,
  query,
  limit,
  onProblem,
}: {
  readonly enabled: boolean;
  readonly query: string;
  readonly limit: number;
  readonly onProblem: (notice: Notice) => void;
}): SearchReply {
  const [reply, setReply] = useState(noReply);
  const report = useEffectEvent(onProblem);

  useEffect(() => {
    const api = window.llp;
    const term = query.trim();
    if (!enabled || !term || !api) return undefined;
    let active = true;
    let version = 0;
    const search = async (): Promise<void> => {
      const request = ++version;
      const isCurrent = (): boolean => active && request === version;
      try {
        const found = await api.library.search({
          query: term,
          limit,
          includeScores: true,
        });
        if (!isCurrent() || found.query !== term) return;
        setReply({
          query,
          matches: [
            ...found.matches.filter(match => !match.score).slice(0, limit),
            ...found.matches.filter(match => match.score).slice(0, limit),
          ],
          failed: false,
          loading: false,
        });
      } catch (cause) {
        logFailure(window.llp, 'Could not search the toolbar library', cause);
        if (!isCurrent()) return;
        setReply({query, matches: noMatches, failed: true, loading: false});
        report(problem('검색 실패'));
      }
    };
    // NOTE(0913vision): For new text the last answer stays on screen until
    // this one comes, so each typed key does not empty the list and refill
    // it. A changed song can make old matches wrong, so they go.
    const refresh = (songChanged: boolean): void => {
      if (!active) return;
      setReply(last =>
        songChanged
          ? {query, matches: noMatches, failed: false, loading: true}
          : {...last, failed: false, loading: true},
      );
      search().catch((cause: unknown) =>
        console.error('Toolbar search callback failed:', cause),
      );
    };
    const stop = api.songs.subscribe(() => refresh(true));
    refresh(false);
    return () => {
      active = false;
      version++;
      stop();
    };
  }, [enabled, query, limit]);
  return reply;
}

/**
 * Opens a chosen result as the library source. A later choice, a new query,
 * a change of the open item or slide, or unmounting drops a pending read, and
 * a read that takes longer than the lookup timeout fails.
 */
function useResultChooser(
  enabled: boolean,
  onProblem: (notice: Notice) => void,
) {
  const defaults = useBibleDefaults();
  const palette = usePaletteInsert(onProblem);
  const alive = useRef(false);
  const selection = useRef({version: 0});

  useEffect(() => {
    alive.current = enabled;
    const pending = selection.current;
    const stop = useShow.subscribe((next, previous) => {
      if (
        next.openItemId !== previous.openItemId ||
        next.selectedTile !== previous.selectedTile
      ) {
        pending.version++;
      }
    });
    return () => {
      alive.current = false;
      pending.version++;
      stop();
    };
  }, [enabled]);

  const choose = async (match: LibrarySearchMatch): Promise<void> => {
    const api = window.llp;
    if (!enabled || !api) return;
    const request = ++selection.current.version;
    const isCurrent = (): boolean =>
      alive.current && request === selection.current.version;
    try {
      const song = await withinLookupTimeout(() =>
        api.library.showSong({songId: match.songId}),
      );
      if (!isCurrent()) return;
      if (song === null) {
        onProblem(problem(songNotFound(match.score), match.title));
      } else {
        workspaceJump('show', () => openLibrarySong(song));
      }
    } catch (cause) {
      logFailure(
        window.llp,
        'Could not open the toolbar library result',
        cause,
      );
      if (isCurrent()) {
        onProblem(problem(songLoadFailed(match.score), match.title));
      }
    }
  };
  const supersede = (): void => {
    selection.current.version++;
  };
  const chooseVerse = async (
    request: BibleLookupRequest,
    add: boolean,
    announce: boolean,
  ): Promise<void> => {
    const api = window.llp;
    if (!api || !enabled) return;
    const version = ++selection.current.version;
    const serviceId = useShow.getState().serviceId;
    const before = add ? rowAfterSelected() : null;
    const output = beginOutputRequest();
    const command = useLive.getState().commandVersion;
    const current = () =>
      alive.current &&
      version === selection.current.version &&
      isOutputRequestCurrent(output, command);
    try {
      const passage = await readVerse(
        () => api.bible.lookup(request),
        current,
        onProblem,
      );
      if (passage === null || defaults === null) return;
      if (add) {
        const item = await newBibleItem(passage, defaults);
        if (item && current() && serviceId === useShow.getState().serviceId) {
          insertNewItem(item, before, {
            report: onProblem,
            announcement: announce ? passage.ref : undefined,
          });
        }
      } else {
        const display = passageSettingsOf(passage, defaults);
        workspaceJump('show', () =>
          openBiblePassage(
            passage,
            quickDisplay({
              ...display,
              quickKeyboardRef: passage.ref,
              focusQuickEnd: true,
            }),
            {before: null},
          ),
        );
      }
    } catch (error) {
      logFailure(api, 'Could not open a Bible search result', error);
    }
  };
  return {choose, supersede, chooseVerse, palette};
}

/**
 * Bounded search and source reads; late replies cannot replace a later choice.
 * With `onOpenPrepSong`, a chosen result goes to 준비's library instead of
 * opening as the 진행 source.
 */
export function useToolbarSearch(
  enabled: boolean,
  onProblem: (notice: Notice) => void,
  onOpenPrepSong?: (songId: SongId) => void,
) {
  const [query, setQuery] = useState('');
  const reply = useSearchReply({
    enabled,
    query,
    limit: TOOLBAR_SEARCH_LIMIT,
    onProblem,
  });
  const {
    choose: openSource,
    supersede,
    chooseVerse,
    palette,
  } = useResultChooser(enabled, onProblem);
  const choose = async (match: LibrarySearchMatch): Promise<void> => {
    if (!enabled) return;
    if (onOpenPrepSong === undefined) {
      await openSource(match);
      return;
    }
    supersede();
    onOpenPrepSong(match.songId);
  };
  const answered = reply.query === query && !reply.loading;
  const typed = query.trim() !== '';
  return {
    query,
    setQuery: (value: string): void => {
      supersede();
      setQuery(value);
    },
    /** The last answered matches, kept while the next search runs. */
    matches: typed ? reply.matches : noMatches,
    loading: typed && !answered,
    failed: answered && reply.failed,
    choose,
    dialog: palette.dialog,
    openVerse: (
      request: BibleLookupRequest,
      add: boolean,
      announce: boolean,
    ): void => {
      if (onOpenPrepSong !== undefined && !add) {
        supersede();
        palette.insert('bible', {
          initial: {ref: request.input, translation: request.translation},
        });
        return;
      }
      chooseVerse(request, add, announce).catch((error: unknown) =>
        console.error(error),
      );
    },
  };
}
