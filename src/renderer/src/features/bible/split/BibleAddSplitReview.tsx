import type {JSX} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import {type VerseInput, planSlides} from '@core/bible';
import {DelayedBusyMark} from '@renderer/ui/tiles/BusyMark';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {verseKey} from './BibleRefinements';
import {SplitReview} from './SplitReview';
import {confirmBibleCuts} from './confirmBibleCuts';
import type {BibleSplit} from '../passageSplitter';
import {useBibleRefinement} from './useBibleRefinement';

/** Opens at the first ready verse and lets later suggestions arrive in place. */
export function BibleAddSplitReview({
  api,
  projection,
  references,
  onComplete,
  onCancel,
  onConfirmed,
}: {
  readonly api: Pick<LlpApi, 'bible' | 'settings'>;
  readonly projection: BibleSplit;
  readonly references: ReadonlyArray<VerseInput['reference']>;
  readonly onComplete: () => void;
  readonly onCancel: () => void;
  readonly onConfirmed?: (verse: VerseInput, texts: readonly string[]) => void;
}): JSX.Element {
  const refinement = useBibleRefinement(api.bible, projection, {references});
  const first = references[0];
  if (
    !refinement.initialized ||
    (first !== undefined && refinement.pending.has(verseKey(first)))
  ) {
    return (
      <Dialog
        title="성경 구절"
        size="s"
        onCancel={onCancel}
        cancelLabel={null}
        initialFocus="surface"
        primary={{label: '취소', onSelect: onCancel}}
      >
        <DelayedBusyMark label="불러오는 중" />
      </Dialog>
    );
  }
  return (
    <SplitReview
      projection={projection}
      references={references}
      pending={refinement.pending}
      suggestCuts={(verse, prefix) => {
        const suggestion = refinement.suggestCuts(verse, prefix);
        return suggestion !== undefined &&
          planSlides(verse.text, suggestion, {...projection.layout, prefix}).ok
          ? suggestion
          : undefined;
      }}
      onCancel={onCancel}
      onConfirm={async (verse, {selection, texts}) => {
        await confirmBibleCuts(api.settings, verse, selection);
        onConfirmed?.(verse, texts);
      }}
      onComplete={onComplete}
    />
  );
}
