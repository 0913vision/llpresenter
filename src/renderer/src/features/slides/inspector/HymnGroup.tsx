import type {JSX} from 'react';
import {HYMNAL_NAMES, hymnTitle} from '@core/hymns';
import {HYMN_COUNTS, type Hymn, type Hymnal} from '@core/schema/songs/hymn';
import type {Slide} from '@core/schema/slides/slide';
import {withHymn, withOwnText} from '@core/slides';
import {NumberField} from '@renderer/ui/fields/NumberField';
import {PropertyGroup, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {SegmentedControl} from '@renderer/ui/choices/SegmentedControl';
import {focusSlides} from '../deckSelection';
import {changeSelected, type ChosenSlides} from './changeSelected';

const HYMNALS: ReadonlyArray<{readonly value: Hymnal; readonly label: string}> =
  [
    {value: 'new', label: HYMNAL_NAMES.new},
    {value: 'unified', label: HYMNAL_NAMES.unified},
  ];

/** Keeps an unedited hymn title in step with a new number in the draft. */
export function draftHymnChange(slide: Slide, hymn: Hymn): Slide {
  const updated = withHymn(slide, hymn);
  return slide.hymn !== undefined &&
    slide.texts['제목'] === hymnTitle(slide.hymn)
    ? withOwnText(updated, '제목', hymnTitle(hymn))
    : updated;
}

/** Which hymn a slide is the title of; its theme writes the rest. */
export function HymnGroup({deck, chosen}: ChosenSlides): JSX.Element {
  const hymn = chosen[0]?.hymn;
  const hymnal = hymn?.hymnal ?? 'new';
  const set = (change: Partial<Hymn>): void => {
    const next = {hymnal, number: hymn?.number ?? 1, ...change};
    const number = Math.min(next.number, HYMN_COUNTS[next.hymnal]);
    changeSelected(deck, slide => {
      return import.meta.env.VITE_HYMN_DRAFT === '1'
        ? draftHymnChange(slide, {...next, number})
        : withHymn(slide, {...next, number});
    });
  };
  return (
    <PropertyGroup title="찬송가">
      <PropertyRow label="종류">
        {({controlId, labelId}) => (
          <SegmentedControl
            id={controlId}
            labelledBy={labelId}
            fill
            options={HYMNALS}
            value={hymnal}
            disabled={deck.readOnly}
            onChange={value => set({hymnal: value})}
          />
        )}
      </PropertyRow>
      <PropertyRow label="장 번호">
        {({controlId}) => (
          <NumberField
            id={controlId}
            value={hymn?.number ?? 0}
            min={1}
            max={HYMN_COUNTS[hymnal]}
            unit="장"
            updateOn="commit"
            onEscape={focusSlides}
            readOnly={deck.readOnly}
            formatValue={value => (value === 0 ? '' : String(value))}
            onChange={number => set({number})}
          />
        )}
      </PropertyRow>
    </PropertyGroup>
  );
}
