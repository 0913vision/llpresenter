import {useMemo, useState, type JSX} from 'react';
import {
  BIBLE_BOOKS,
  cutsOfVerse,
  sameVerse,
  type VerseInput,
  offsetsFromChunks,
  planSlides,
  planSlidesAtOffsets,
  verseLabel,
} from '@core/bible';
import type {BibleCutSelection} from '@core/schema/bible/bibleCuts';
import type {BibleSplit} from '../passageSplitter';
import {verseKey} from '@core/slides';
import {SplitEditor} from './SplitEditor';
import {useAlive} from '@renderer/ui/useAlive';

function reviewPlan(projection: BibleSplit, verse: VerseInput) {
  const parts = projection.parts.filter(part =>
    sameVerse(part.reference, verse.reference),
  );
  const prefix = projection.numbered ? `${verseLabel(verse.reference)} ` : '';
  const layout = {...projection.layout, prefix};
  const cuts = cutsOfVerse(parts, verse.reference);
  const plan = planSlides(verse.text, cuts, layout);
  const sameParts =
    parts.length === plan.slides.length &&
    parts.every((part, index) => part.text === plan.slides[index]?.text);
  if (plan.ok && sameParts) return {cuts, plan};

  const offsets = offsetsFromChunks(verse.text, parts);
  const automatic =
    offsets === undefined
      ? null
      : planSlidesAtOffsets(verse.text, offsets, layout);
  if (automatic?.ok && offsets !== undefined) {
    return {cuts: automatic.cuts, plan: automatic, offsets};
  }
  return {cuts, plan};
}

/** Reads later pages from current results while the visible page keeps its own edits. */
export function SplitReview({
  projection,
  references,
  onConfirm,
  onComplete,
  onCancel,
}: {
  readonly projection: BibleSplit;
  readonly references: ReadonlyArray<VerseInput['reference']>;
  readonly onConfirm: (
    verse: VerseInput,
    cut: {
      readonly selection: BibleCutSelection;
      readonly texts: readonly string[];
    },
  ) => Promise<void>;
  readonly onComplete: () => void;
  readonly onCancel: () => void;
}): JSX.Element | null {
  const [position, setPosition] = useState(0);
  const active = useAlive();
  const queue = useMemo(
    () =>
      references.flatMap(reference => {
        const key = `${reference.translation}:${verseKey(reference)}`;
        const verse = projection.verses.find(verse =>
          sameVerse(verse.reference, reference),
        );
        if (verse === undefined) return [];
        const prefix = projection.numbered ? `${verseLabel(reference)} ` : '';
        const prepared = reviewPlan(projection, verse);
        return [{key, verse, prefix, prepared}];
      }),
    [references, projection],
  );
  const entry = queue[position];
  if (entry === undefined) return null;
  const reference = entry.verse.reference;
  return (
    <SplitEditor
      key={entry.key}
      verse={entry.verse}
      cuts={entry.prepared.cuts}
      prefix={entry.prefix}
      label={`${BIBLE_BOOKS.find(book => book.id === reference.book)?.korean ?? '성경'} ${reference.chapter}:${verseLabel(reference)}`}
      layout={projection.layout}
      theme={projection.theme}
      address={projection.address}
      preparedPlan={entry.prepared.plan}
      ruleBased={entry.prepared.offsets !== undefined}
      position={position}
      total={queue.length}
      onCancel={onCancel}
      onConfirm={async (cuts, texts) => {
        const offsets = entry.prepared.offsets;
        await onConfirm(entry.verse, {
          selection:
            offsets === undefined ? {cuts} : {cuts: offsets, unit: 'character'},
          texts,
        });
        if (!active.current) return;
        if (position + 1 < queue.length) setPosition(position + 1);
        else onComplete();
      }}
    />
  );
}
