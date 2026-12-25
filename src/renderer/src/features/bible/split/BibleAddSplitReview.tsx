import type {JSX} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import {type VerseInput} from '@core/bible';
import {SplitReview} from './SplitReview';
import {confirmBibleCuts} from './confirmBibleCuts';
import type {BibleSplit} from '../passageSplitter';
export function BibleAddSplitReview({
  api,
  projection,
  references,
  onComplete,
  onCancel,
  onConfirmed,
}: {
  readonly api: Pick<LlpApi, 'settings'>;
  readonly projection: BibleSplit;
  readonly references: ReadonlyArray<VerseInput['reference']>;
  readonly onComplete: () => void;
  readonly onCancel: () => void;
  readonly onConfirmed?: (verse: VerseInput, texts: readonly string[]) => void;
}): JSX.Element {
  return (
    <SplitReview
      projection={projection}
      references={references}
      onCancel={onCancel}
      onConfirm={async (verse, {selection, texts}) => {
        await confirmBibleCuts(api.settings, verse, selection);
        onConfirmed?.(verse, texts);
      }}
      onComplete={onComplete}
    />
  );
}
