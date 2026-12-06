import {useState, type JSX} from 'react';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';
import {changeSlides} from '@core/slides';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {isComposing} from '@renderer/ui/fields/ime';
import {PropertyGroup, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import type {ChosenSlides} from './changeSelected';

/** Edits the notes of the selected slides as one undoable change. */
export function SlideNotesField({deck, chosen}: ChosenSlides): JSX.Element {
  const [draft, setDraft] = useState<string | null>(null);
  const value = chosen[0]?.notes ?? '';
  const mixed = chosen.some(slide => (slide.notes ?? '') !== value);
  const commit = (): void => {
    if (draft === null) return;
    setDraft(null);
    if (deck.readOnly) return;
    const ids = new Set(chosen.map(slide => slide.id));
    deck.edit(slides =>
      changeSlides(slides, ids, slide =>
        (slide.notes ?? '') === draft ? slide : {...slide, notes: draft},
      ),
    );
  };
  return (
    <PropertyGroup>
      <PropertyRow label="노트" alignTop>
        {({controlId}) => (
          <TextArea
            id={controlId}
            value={draft ?? (mixed ? '' : value)}
            placeholder={mixed ? '혼합' : undefined}
            disabled={deck.readOnly}
            maxLength={SLIDE_LIMITS.notes}
            onChange={setDraft}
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
                if (key === 'z' || key === 'y') event.stopPropagation();
              }
            }}
          />
        )}
      </PropertyRow>
    </PropertyGroup>
  );
}
