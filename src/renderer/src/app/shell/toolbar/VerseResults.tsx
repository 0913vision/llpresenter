import type {JSX} from 'react';
import {verseQuery, verseSnippet} from '@core/bible';
import type {BibleSearchHit} from '@core/schema/bible/bibleSearch';
import {ResultHeading} from './ResultHeading';
import styles from './VerseResults.module.css';

export function VerseResults({
  query,
  hits,
  count,
  selected,
  id,
  point,
  choose,
  row,
}: {
  readonly query: string;
  readonly hits: readonly BibleSearchHit[];
  readonly count: number;
  readonly selected: string | undefined;
  readonly id: (hit: BibleSearchHit) => string;
  readonly point: (hit: BibleSearchHit) => void;
  readonly choose: (hit: BibleSearchHit) => void;
  readonly row: string | undefined;
}): JSX.Element | null {
  if (!hits.length) return null;
  const {words} = verseQuery(query);
  return (
    <>
      <ResultHeading label="말씀" count={count} />
      {hits.map(hit => (
        <button
          key={hit.ref}
          type="button"
          role="option"
          id={id(hit)}
          aria-selected={selected === hit.ref}
          tabIndex={-1}
          className={row}
          onMouseDown={event => event.preventDefault()}
          onMouseMove={() => point(hit)}
          onClick={() => choose(hit)}
        >
          <span className={styles.ref}>{hit.ref}</span>
          <span className={styles.line}>
            {verseSnippet(hit.text, words).map((part, index) =>
              part.matched ? <mark key={index}>{part.text}</mark> : part.text,
            )}
          </span>
        </button>
      ))}
    </>
  );
}
