import {useRef, useState, type JSX} from 'react';
import {SLIDE_LIMITS, type Slide} from '@core/schema/slides/slide';
import {changeSlides} from '@core/slides';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {isComposing} from '@renderer/ui/fields/ime';
import {selectedSlides, useDeckSelection} from '../deckSelection';
import type {SlideDeck} from '../slideDeck';
import type {FieldPositions} from '@core/common/undoHistory';
import {useFieldHistory} from '../texts/useFieldHistory';
import {replayFromFields} from '../texts/useSlideText';
import styles from './SlideNotesField.module.css';

/** Edits the notes of the selected slides as one undoable change. */
export function SlideNotesField({
  deck,
  chosen,
}: {
  readonly deck: SlideDeck;
  readonly chosen: readonly Slide[];
}): JSX.Element {
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const positions = useRef<FieldPositions | null>(null);
  const history = useFieldHistory(input, deck.id, {
    id: chosen[0]?.id,
    box: '',
    surface: 'notes',
  });
  const value = chosen[0]?.notes ?? '';
  const mixed = chosen.some(slide => (slide.notes ?? '') !== value);
  const commit = (): void => {
    if (draft === null) return;
    const recorded = positions.current;
    positions.current = null;
    setDraft(null);
    if (
      deck.readOnly ||
      chosen.length === 0 ||
      draft.length > SLIDE_LIMITS.notes
    ) {
      return;
    }
    const ids = new Set(chosen.map(slide => slide.id));
    deck.edit(
      slides =>
        changeSlides(slides, ids, slide =>
          (slide.notes ?? '') === draft ? slide : {...slide, notes: draft},
        ),
      undefined,
      recorded ?? undefined,
    );
  };
  return (
    <TextArea
      {...history.attributes}
      ref={input}
      data-slide-field={chosen[0]?.id}
      data-slide-notes={deck.id}
      aria-label="노트"
      className={styles.paneField}
      value={draft ?? (mixed ? '' : value)}
      placeholder={mixed ? '혼합' : undefined}
      disabled={deck.readOnly || chosen.length === 0}
      maxLength={SLIDE_LIMITS.notes}
      onChange={text => {
        const next = history.positions(chosen.map(slide => slide.id));
        positions.current = {
          before: positions.current?.before ?? next.before,
          after: next.after,
        };
        setDraft(text);
      }}
      onBlur={commit}
      onKeyDown={event => {
        if (isComposing(event)) return;
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.blur();
        }
        if (draft !== null && (event.ctrlKey || event.metaKey)) {
          const key = event.key.toLowerCase();
          if (
            key === 'z' &&
            !event.shiftKey &&
            !event.altKey &&
            !deck.readOnly
          ) {
            commit();
          } else if (key === 'z' || key === 'y') {
            event.stopPropagation();
          }
        }
      }}
    />
  );
}

/** The notes for the current slide selection under the 준비 grid. */
export function SelectedSlideNotes({
  deck,
}: {
  readonly deck: SlideDeck;
}): JSX.Element {
  const selection = useDeckSelection(deck);
  const chosen = selectedSlides(deck, selection);
  return (
    <div
      className={styles.pane}
      onKeyDown={event => replayFromFields(deck, event)}
    >
      <SlideNotesField
        key={notesSelectionKey(chosen)}
        deck={deck}
        chosen={chosen}
      />
    </div>
  );
}

/** A selection change starts a field draft for those slide identities. */
function notesSelectionKey(chosen: readonly Slide[]): string {
  return chosen
    .map(slide => slide.id)
    .sort()
    .join(',');
}
