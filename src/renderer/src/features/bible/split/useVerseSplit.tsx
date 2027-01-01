import {useState, type JSX} from 'react';
import {BIBLE_BOOKS, verseLabel} from '@core/bible';
import {
  addedPassageAddress,
  slidesOfVerse,
  replaceVerse,
  verseSlides,
} from '@core/slides';
import type {BiblePassage} from '@core/schema/bible/biblePassage';
import type {SlideId} from '@core/schema/common/ids';
import type {Slide, VerseReference} from '@core/schema/slides/slide';
import {
  selectAdded,
  focusedSlide,
  useDeckSelection,
} from '../../slides/deckSelection';
import type {SlideDeck} from '../../slides/slideDeck';
import type {Report} from '@renderer/session/service/serviceEdit';
import {slideMaking} from '@renderer/platform/documents/themes';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {warningNotice} from '@renderer/ui/popups/notices';
import {confirmBibleCuts} from './confirmBibleCuts';
import {passageSplitter, type BibleSplit} from '../passageSplitter';
import {usePassageText} from '../passageText';
import {SplitReview} from './SplitReview';
import {verseSplitReason} from './verseSplitReason';

const NO_DECK = {id: '', slides: []};

interface Cut {
  readonly split: BibleSplit;
  readonly reference: VerseReference;
}

/**
 * The passage a verse is of: the item's own, or the verse by itself. A verse of
 * a passage added to a sermon carries its own address and is read by itself.
 */
function passageOf(
  deck: SlideDeck,
  slide: Slide | undefined,
): Pick<BiblePassage, 'translation' | 'ref'> | undefined {
  const {item} = deck;
  const added =
    item?.kind === 'sermon' &&
    slide !== undefined &&
    addedPassageAddress(slide) !== undefined;
  if (item !== undefined && 'passage' in item && !added) return item.passage;
  const verse = slide?.verse;
  const book = BIBLE_BOOKS.find(entry => entry.id === verse?.book);
  return verse === undefined || book === undefined
    ? undefined
    : {
        translation: verse.translation,
        ref: `${book.korean} ${verse.chapter}:${verseLabel(verse)}`,
      };
}

/** Cuts the verse of the selected slide between its words. */
export function useVerseSplit(
  deck: SlideDeck | null,
  report: Report,
  /** The slide whose verse is meant; the selected one when absent. */
  slideId?: SlideId,
): {
  readonly reason: string | undefined;
  readonly open: () => void;
  readonly dialog: JSX.Element | null;
} {
  const selection = useDeckSelection(deck ?? NO_DECK);
  const slide =
    deck === null
      ? undefined
      : slideId === undefined
        ? focusedSlide(deck, selection)
        : deck.slides.find(entry => entry.id === slideId);
  const verse = slide?.verse;
  const text = usePassageText(
    deck === null ? undefined : passageOf(deck, slide),
  );
  const [cut, setCut] = useState<Cut | null>(null);
  const reason = verseSplitReason(deck, verse, text);
  const open = (): void => {
    if (
      deck === null ||
      reason !== undefined ||
      text === null ||
      verse === undefined
    ) {
      return;
    }
    const numbered =
      deck.item !== undefined && 'passage' in deck.item
        ? deck.item.passage.verseNumbers
        : (slide?.texts['본문'] ?? '').startsWith(`${verseLabel(verse)} `);
    const split = passageSplitter()?.split(text, {
      verseNumbers: numbered,
      slides: deck.slides,
      theme: slide?.theme,
    });
    if (split == null) {
      report(warningNotice('bible-split', '성경 구절을 나눌 수 없습니다.'));
      return;
    }
    setCut({split, reference: verse});
  };
  useWindowShortcuts([
    {
      id: 'bible.splitEdit',
      when: () => cut === null && verse !== undefined,
      unavailable: () => reason,
      run: open,
    },
  ]);
  const apply = ({split, reference}: Cut, texts: readonly string[]): void => {
    if (deck === null) return;
    const before = slidesOfVerse(deck.slides, reference);
    const own = split.numbered ? `${verseLabel(reference)} ` : '';
    const made = verseSlides(slideMaking(), {
      reference,
      texts: texts.map((part, index) => (index === 0 ? own + part : part)),
      address: before[0]?.texts['주소'],
      before,
    });
    deck.edit(slides => replaceVerse(slides, reference, made));
    selectAdded(
      deck.id,
      made.slice(0, 1).map(entry => entry.id),
    );
  };
  const dialog =
    cut === null ? null : (
      <SplitReview
        projection={cut.split}
        references={[cut.reference]}
        onCancel={() => setCut(null)}
        onConfirm={async (entry, {selection: chosen, texts}) => {
          const api = window.llp;
          if (api !== undefined) {
            await confirmBibleCuts(api.settings, entry, chosen).catch(
              (error: unknown) =>
                console.error('Could not remember the cut of a verse', error),
            );
          }
          apply(cut, texts);
        }}
        onComplete={() => setCut(null)}
      />
    );
  return {reason, open, dialog};
}
