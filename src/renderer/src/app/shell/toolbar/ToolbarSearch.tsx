import {restoreWorkspaceFocus} from '@renderer/platform/restoreWorkspaceFocus';
import {useShowFieldFocus} from '@renderer/platform/useShowFieldFocus';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {useShortcutText} from '@renderer/ui/keys/commandBindings';
import {ariaShortcut, useTooltip} from '@renderer/ui/popups/Tooltip';
import {
  Fragment,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import {useVerseSearch} from './useVerseSearch';
import {ResultHeading} from './ResultHeading';
import {VerseResults} from './VerseResults';
import type {BibleSearchHit} from '@core/schema/bible/bibleSearch';
import type {BibleLookupRequest} from '@core/schema/bible/bibleLookup';
import type {SongId} from '@core/schema/common/ids';
import type {LibrarySearchMatch} from '@core/schema/songs/librarySearch';
import {hymnListLabel} from '@core/schema/songs/hymn';
import {TitleWithSuffix} from '@renderer/ui/text/TitleWithSuffix';
import {Icon} from '@renderer/ui/Icon';
import {TextField} from '@renderer/ui/fields/TextField';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import type {Notice} from '@renderer/ui/popups/notices';
import {MatchedText} from '@renderer/ui/text/MatchedText';
import {useToolbarSearch, TOOLBAR_SEARCH_LIMIT} from './useToolbarSearch';
import styles from './ToolbarSearch.module.css';
import {showSearchResults} from './searchResults';
import type {WorkspaceTab} from '@renderer/app/useWorkspaceTabs';
import {useOrderAddReason} from '@renderer/session/service/orderReasons';
import {
  insertLibrarySong,
  rowAfterSelected,
} from '@renderer/session/service/insertIntoOrder';

const SONG_ICON_SIZE = 16;
const NO_RESULT = -1;
const WORKSPACE_UNAVAILABLE_TIP =
  '이 작업 공간에서는 검색 결과를 열 수 없습니다.';

type ResultKey = 'ArrowDown' | 'ArrowUp';

function logProblem(notice: Notice): void {
  console.error('Toolbar search failed:', notice.key);
}

/**
 * Moves the pointed result. Down stops at the last result; Up from no result
 * starts at the last one and stops at the first.
 */
export function nextPointed(
  current: number,
  key: ResultKey,
  count: number,
): number {
  if (key === 'ArrowDown') return Math.min(current + 1, count - 1);
  return current === NO_RESULT ? count - 1 : Math.max(0, current - 1);
}

function optionIdOf(listId: string, match: LibrarySearchMatch): string {
  return `${listId}-${match.songId}`;
}

function isResultKey(code: string): code is ResultKey {
  return code === 'ArrowDown' || code === 'ArrowUp';
}

function statusLabel({
  loading,
  failed,
}: {
  readonly loading: boolean;
  readonly failed: boolean;
}): string {
  if (loading) return '검색 중';
  return failed ? '검색 실패' : '검색 결과 없음';
}

function useCloseOnOutsidePointer(
  open: boolean,
  root: RefObject<HTMLElement | null>,
  onOutside: () => void,
): void {
  const closeOutside = useEffectEvent(onOutside);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event: PointerEvent): void => {
      if (
        event.target instanceof Node &&
        !root.current?.contains(event.target)
      ) {
        closeOutside();
      }
    };
    window.addEventListener('pointerdown', outside, true);
    return () => window.removeEventListener('pointerdown', outside, true);
  }, [open, root]);
}

function ResultRow({
  match,
  query,
  id,
  selected,
  onPoint,
  onChoose,
}: {
  readonly match: LibrarySearchMatch;
  readonly query: string;
  readonly id: string;
  readonly selected: boolean;
  readonly onPoint: () => void;
  readonly onChoose: () => void;
}): JSX.Element {
  const lyrics = match.match.kind === 'lyrics' ? match.match.line : null;
  return (
    <button
      type="button"
      role="option"
      id={id}
      aria-selected={selected}
      tabIndex={-1}
      className={lyrics ? `${styles.row} ${styles.double}` : styles.row}
      onMouseDown={event => event.preventDefault()}
      onMouseMove={onPoint}
      onClick={onChoose}
    >
      <Icon name={match.score ? 'score' : 'song'} size={SONG_ICON_SIZE} />
      <span className={styles.lines}>
        <TitleWithSuffix suffix={hymnListLabel(match.hymn)}>
          <MatchedText
            text={match.title}
            query={query}
            className={styles.line}
          />
        </TitleWithSuffix>
        {lyrics ? (
          <MatchedText
            text={lyrics}
            query={query}
            className={`${styles.line} ${styles.sub}`}
          />
        ) : null}
      </span>
      <span className={styles.meta}>슬라이드 {match.slideCount}개</span>
    </button>
  );
}

/**
 * A toolbar search field and its bounded list; choosing only opens a source.
 * Enter with matches but no selection shows all results in the center column.
 */
export function ToolbarSearch({
  enabled,
  tab = 'show',
  addsToOrder,
  onProblem = logProblem,
  onOpenPrepSong,
  focusSearch = false,
  onSearchFocused,
}: {
  readonly enabled: boolean;
  /** The tab whose center column shows the full results. */
  readonly tab?: WorkspaceTab | undefined;
  /** 준비 adds a result to the 예배 순서; 진행 only opens it. */
  readonly addsToOrder: boolean;
  readonly onProblem?: ((notice: Notice) => void) | undefined;
  readonly onOpenPrepSong?: ((songId: SongId) => void) | undefined;
  readonly focusSearch?: boolean | undefined;
  readonly onSearchFocused?: (() => void) | undefined;
}): JSX.Element {
  const search = useToolbarSearch(enabled, onProblem, onOpenPrepSong);
  const addReason = useOrderAddReason();
  const addTooltip = useTooltip(addReason ? {text: addReason} : undefined);
  const root = useRef<HTMLDivElement>(null);
  const {previousFocus, onFocusCapture} = useShowFieldFocus();
  const [completedOpens, setCompletedOpens] = useState(0);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [pointedId, setPointedId] = useState<string | null>(null);
  const expanded = enabled && open && search.query.trim() !== '';
  const pointed = search.matches.findIndex(match => match.songId === pointedId);
  const verses = useVerseSearch(
    enabled ? search.query : '',
    TOOLBAR_SEARCH_LIMIT,
    enabled && open,
  );
  const selected = search.matches[pointed];
  const verseIndex = verses.hits.findIndex(hit => hit.ref === pointedId);
  const verse = verses.hits[verseIndex];
  const scoreCount = search.matches.filter(match => match.score).length;
  const count = search.matches.length + verses.hits.length;
  const verseId = (hit: BibleSearchHit) =>
    `${listId}-verse-${hit.ref.replaceAll(' ', '-')}`;
  const activeId = verse
    ? verseId(verse)
    : selected
      ? optionIdOf(listId, selected)
      : undefined;
  const openVerse = (request: BibleLookupRequest, add: boolean): void => {
    setOpen(false);
    search.openVerse(request, add, tab === 'library');
  };
  const chooseVerse = (hit: BibleSearchHit, add = false): void =>
    openVerse({translation: verses.translation, input: hit.ref}, add);
  useEffect(() => {
    if (!focusSearch || !enabled) return;
    const input = root.current?.querySelector('input');
    if (input === undefined || input === null) return;
    input.focus();
    input.select();
    onSearchFocused?.();
  }, [focusSearch, enabled, onSearchFocused]);
  useEffect(() => {
    if (!expanded || !activeId) return;
    document.getElementById(activeId)?.scrollIntoView({block: 'nearest'});
  }, [expanded, activeId]);
  useCloseOnOutsidePointer(open, root, () => setOpen(false));

  const restoreAfterOpen = useEffectEvent(() => {
    // NOTE(0913vision): Let the order list update its tab stop before returning
    // focus. A move away from the field during the read takes precedence.
    if (
      tab === 'show' &&
      !open &&
      root.current?.contains(document.activeElement)
    ) {
      restoreWorkspaceFocus({tab, previousFocus: previousFocus.current});
    }
  });
  useEffect(() => {
    if (completedOpens > 0) restoreAfterOpen();
  }, [completedOpens]);

  const choose = (match: LibrarySearchMatch, afterOpen?: () => void): void => {
    setOpen(false);
    if (onOpenPrepSong !== undefined) {
      root.current?.querySelector('input')?.blur();
    }
    search
      .choose(match)
      .then(afterOpen)
      .catch((cause: unknown) =>
        console.error('Toolbar result callback failed:', cause),
      );
  };
  const chooseFromField = (match: LibrarySearchMatch): void => {
    choose(match, () => {
      if (tab === 'show' && onOpenPrepSong === undefined) {
        setCompletedOpens(count => count + 1);
      }
    });
  };
  const searchShortcut = useShortcutText('search.focus');
  const addShortcut = useShortcutText('search.addToService');
  const firstReady = addsToOrder && !search.loading && !verses.pending;
  const songToAdd =
    selected ?? (firstReady && !verse ? search.matches[0] : undefined);
  const verseToAdd =
    verse ?? (firstReady && !songToAdd ? verses.hits[0] : undefined);
  useWindowShortcuts([
    {
      id: 'search.addToService',
      context: 'search',
      when: event =>
        (addsToOrder || verseToAdd !== undefined) &&
        expanded &&
        (songToAdd !== undefined || verseToAdd !== undefined) &&
        event.target instanceof HTMLInputElement &&
        root.current?.contains(event.target) === true,
      run: () => {
        if (addReason !== undefined) return;
        root.current?.querySelector('input')?.select();
        if (verseToAdd) {
          chooseVerse(verseToAdd, true);
          return;
        }
        if (!songToAdd) return;
        insertLibrarySong(songToAdd.songId, rowAfterSelected(), {
          report: onProblem,
          announce: tab === 'library',
        });
        setOpen(false);
      },
    },
  ]);
  const keys = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (isComposing(event)) return;
    const first = search.matches[0];
    const altOnly =
      event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey;
    if (event.code === 'Enter' && altOnly && expanded && first) {
      // NOTE(0913vision): The list may still show the last answer; only a
      // finished search opens its first match.
      if (search.loading) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      chooseFromField(first);
      return;
    }
    if (hasModifier(event)) return;
    if (
      event.key === 'Escape' &&
      search.query === '' &&
      !event.defaultPrevented
    ) {
      event.preventDefault();
      setOpen(false);
      restoreWorkspaceFocus({tab, previousFocus: previousFocus.current});
      return;
    }
    if (event.code === 'Enter' && expanded && !selected && !verse) {
      if (count === 0 && !search.loading && !verses.pending) return;
      event.preventDefault();
      setOpen(false);
      showSearchResults({
        query: search.query.trim(),
        tab,
        previousFocus: previousFocus.current,
        openVerse: (request, add) => search.openVerse(request, add, true),
        open: choose,
        addsToOrder,
      });
      return;
    }
    if (count === 0) return;
    if (isResultKey(event.code)) {
      event.preventDefault();
      if (!expanded) {
        setOpen(true);
        return;
      }
      const current = verse ? search.matches.length + verseIndex : pointed;
      const next = nextPointed(current, event.code, count);
      setPointedId(
        search.matches[next]?.songId ??
          verses.hits[next - search.matches.length]?.ref ??
          null,
      );
    } else if (event.code === 'Enter' && expanded && verse) {
      event.preventDefault();
      chooseVerse(verse);
    } else if (event.code === 'Enter' && expanded && selected) {
      event.preventDefault();
      chooseFromField(selected);
    }
  };
  return (
    <div className={styles.center}>
      {search.dialog}
      <div
        ref={root}
        onFocusCapture={onFocusCapture}
        className={styles.search}
        onBlur={event => {
          if (
            !(event.relatedTarget instanceof Node) ||
            !event.currentTarget.contains(event.relatedTarget)
          ) {
            setOpen(false);
          }
        }}
      >
        <TextField
          ring
          clearable
          icon="search"
          block
          placeholder="곡, 악보, 가사, 초성, 말씀"
          aria-label="검색"
          aria-keyshortcuts={
            searchShortcut === undefined
              ? undefined
              : ariaShortcut(searchShortcut)
          }
          disabled={!enabled || !window.llp}
          title={!enabled ? WORKSPACE_UNAVAILABLE_TIP : undefined}
          role="combobox"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          aria-activedescendant={expanded ? activeId : undefined}
          value={search.query}
          onChange={value => {
            search.setQuery(value);
            setPointedId(null);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={keys}
        />
        {expanded ? (
          <div className={styles.popup}>
            <div
              role="listbox"
              id={listId}
              className={styles.list}
              aria-label="곡 및 악보 검색 결과"
              aria-busy={search.loading || verses.busy}
            >
              {search.matches.map((match, index) => (
                <Fragment key={match.songId}>
                  {index === search.matches.length - scoreCount ? (
                    <ResultHeading label="악보" count={scoreCount} />
                  ) : null}
                  <ResultRow
                    match={match}
                    query={search.query}
                    id={optionIdOf(listId, match)}
                    selected={match.songId === pointedId}
                    onPoint={() => setPointedId(match.songId)}
                    onChoose={() => chooseFromField(match)}
                  />
                </Fragment>
              ))}
              <VerseResults
                query={search.query}
                hits={verses.hits}
                count={verses.count}
                selected={verse?.ref}
                id={verseId}
                point={hit => setPointedId(hit.ref)}
                choose={chooseVerse}
                row={styles.row}
              />
              {verses.busy ||
              (count === 0 && (search.loading || !verses.pending)) ? (
                <div role="status" className={styles.status}>
                  {statusLabel({
                    failed: search.failed || verses.failed,
                    loading: search.loading || verses.busy,
                  })}
                </div>
              ) : null}
            </div>
            {count > 0 ? (
              <div className={styles.footer}>
                <span>Enter 검색 결과</span>
                {search.matches.length ? (
                  <span>
                    Alt Enter 첫 {search.matches[0]?.score ? '악보' : '곡'} 열기
                  </span>
                ) : null}
                {addsToOrder ? (
                  <span
                    {...addTooltip.targetProps}
                    aria-disabled={addReason !== undefined}
                  >
                    {addShortcut === undefined ? '' : `${addShortcut} `}예배
                    순서에 추가
                  </span>
                ) : null}
              </div>
            ) : null}
            {addTooltip.tooltip}
          </div>
        ) : null}
      </div>
    </div>
  );
}
