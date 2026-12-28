import {
  BIBLE_SEARCH_LIMIT,
  type BibleSearchHit,
} from '@core/schema/bible/bibleSearch';
import {useVerseSearch} from './useVerseSearch';
import {ResultHeading} from './ResultHeading';
import {VerseResults} from './VerseResults';
import {useOrderAddReason} from '@renderer/session/service/orderReasons';
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
} from 'react';
import {LIBRARY_SEARCH_LIMITS} from '@core/schema/songs/librarySearch';
import {hymnListLabel} from '@core/schema/songs/hymn';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {Icon} from '@renderer/ui/Icon';
import {MatchedText} from '@renderer/ui/text/MatchedText';
import {TitleWithSuffix} from '@renderer/ui/text/TitleWithSuffix';
import {EmptyState} from '@renderer/ui/lists/EmptyState';
import {ROW_POINTER_CLASS} from '@renderer/ui/lists/rowPointer';
import {classNames} from '@renderer/ui/classNames';
import {
  Panel,
  PanelActions,
  PanelBody,
  PanelHeader,
  PanelTitle,
} from '@renderer/ui/panels/Panel';
import type {Notice} from '@renderer/ui/popups/notices';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {
  insertLibrarySong,
  rowAfterSelected,
} from '@renderer/session/service/insertIntoOrder';
import {closeSearchResults, type ShownSearch} from './searchResults';
import {useSearchReply} from './useToolbarSearch';
import styles from './SearchResultsPanel.module.css';

const SONG_ICON_SIZE = 16;

/**
 * All the songs and scores a toolbar search found, in the center column: each with the
 * lyric line it was found by. Arrows choose, Enter or a click opens, Ctrl
 * Enter adds to the 예배 순서 where that is possible, and Escape or × closes.
 */
export function SearchResultsPanel({
  shown,
  onProblem,
}: {
  readonly shown: ShownSearch;
  readonly onProblem: (notice: Notice) => void;
}): JSX.Element {
  const reply = useSearchReply({
    enabled: true,
    query: shown.query,
    limit: LIBRARY_SEARCH_LIMITS.max,
    onProblem,
  });
  const answered = reply.query === shown.query && !reply.loading;
  // NOTE(0913vision): A new search keeps the last matches until it answers.
  const matches = reply.matches;
  const verses = useVerseSearch(shown.query, BIBLE_SEARCH_LIMIT);
  const scoreCount = matches.filter(match => match.score).length;
  const count = matches.length + verses.hits.length;
  const addReason = useOrderAddReason();
  const verseId = (hit: BibleSearchHit) =>
    `search-verse-${hit.ref.replaceAll(' ', '-')}`;
  const [pointed, setPointed] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.focus({preventScroll: true});
  }, [shown]);
  const verse = verses.hits[pointed - matches.length];
  const chooseVerse = (hit: BibleSearchHit, add = false): void => {
    if (add && addReason !== undefined) return;
    closeSearchResults();
    shown.openVerse?.({input: hit.ref, translation: verses.translation}, add);
  };
  const open = (index: number): void => {
    const hit = verses.hits[index - matches.length];
    if (hit) {
      chooseVerse(hit);
      return;
    }
    const match = matches[index];
    if (match === undefined) return;
    closeSearchResults();
    shown.open(match);
  };
  const keys = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeSearchResults();
      return;
    }
    if (
      event.key === 'Enter' &&
      event.altKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.metaKey
    ) {
      event.preventDefault();
      if (answered && matches[0]) open(0);
      return;
    }
    if (event.key === 'Enter' && event.ctrlKey && verse) {
      event.preventDefault();
      chooseVerse(verse, true);
      return;
    }
    if (event.key === 'Enter' && event.ctrlKey && shown.addsToOrder) {
      event.preventDefault();
      const match = matches[pointed];
      if (match !== undefined) {
        insertLibrarySong(match.songId, rowAfterSelected(), {
          report: onProblem,
          announce: true,
        });
      }
      return;
    }
    if (hasModifier(event)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      open(pointed);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setPointed(at => Math.min(Math.max(at + step, 0), count - 1));
    }
  };
  const status =
    verses.pending || count > 0
      ? null
      : !answered
        ? '검색 중'
        : reply.failed || verses.failed
          ? '검색 실패'
          : '검색 결과 없음';
  return (
    <Panel label="검색 결과" className={styles.panel}>
      <PanelHeader>
        <PanelTitle
          title="검색 결과"
          meta={`"${shown.query}" ${answered ? `${matches.length - scoreCount}곡${scoreCount ? ` 악보 ${scoreCount}개` : ''}` : ''}`}
        />
        <PanelActions>
          <IconButton
            icon="x"
            label="검색 결과 닫기"
            shortcut="Esc"
            onClick={closeSearchResults}
          />
        </PanelActions>
      </PanelHeader>
      <PanelBody variant="flush" className={styles.body}>
        {status === null ? null : <EmptyState text={status} />}
        <div
          ref={list}
          role="listbox"
          aria-label="검색 결과"
          tabIndex={0}
          className={styles.list}
          aria-activedescendant={
            verse
              ? verseId(verse)
              : matches[pointed] === undefined
                ? undefined
                : `search-result-${matches[pointed].songId}`
          }
          onKeyDown={keys}
        >
          {matches.map((match, index) => (
            <Fragment key={match.songId}>
              {index === matches.length - scoreCount ? (
                <ResultHeading label="악보" count={scoreCount} />
              ) : null}
              <div
                id={`search-result-${match.songId}`}
                role="option"
                aria-selected={index === pointed}
                className={classNames(styles.row, ROW_POINTER_CLASS)}
                onMouseMove={() => setPointed(index)}
                onClick={() => open(index)}
              >
                <Icon
                  name={match.score ? 'score' : 'song'}
                  size={SONG_ICON_SIZE}
                />
                <span className={styles.lines}>
                  <TitleWithSuffix suffix={hymnListLabel(match.hymn)}>
                    <MatchedText
                      text={match.title}
                      query={shown.query}
                      className={styles.title}
                    />
                  </TitleWithSuffix>
                  {match.match.kind === 'lyrics' ? (
                    <MatchedText
                      text={match.match.line}
                      query={shown.query}
                      className={styles.sub}
                    />
                  ) : null}
                </span>
                <span className={styles.meta}>
                  슬라이드 {match.slideCount}개
                </span>
              </div>
            </Fragment>
          ))}
          {verses.busy ? (
            <div role="status" className={styles.meta}>
              검색 중
            </div>
          ) : null}
          <VerseResults
            query={shown.query}
            hits={verses.hits}
            count={verses.count}
            selected={verse?.ref}
            id={verseId}
            point={hit => setPointed(matches.length + verses.hits.indexOf(hit))}
            choose={chooseVerse}
            row={styles.verse}
          />
        </div>
      </PanelBody>
    </Panel>
  );
}
